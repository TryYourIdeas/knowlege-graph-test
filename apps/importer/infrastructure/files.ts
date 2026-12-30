import { createHash } from 'node:crypto'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, isAbsolute, join } from 'node:path'
import { extractText, getDocumentProxy } from 'unpdf'
import { DirectoryError } from '../domain/ingestion'
import type { FileSource } from '#core/domain/ports'

const EXTENSIONS = new Set(['.md', '.txt', '.pdf'])
const MAX_BYTES = 20 * 1024 * 1024

async function resolveDirectory(input: string): Promise<string> {
  const expanded = input.trim().replace(/^~(?=$|\/)/, homedir())
  if (!isAbsolute(expanded)) throw new DirectoryError('Enter an absolute path, or a path that starts with ~')
  const directory = await realpath(expanded).catch(() => { throw new DirectoryError(`Directory not found: ${expanded}`) })
  if (!(await stat(directory)).isDirectory()) throw new DirectoryError(`Not a directory: ${directory}`)
  return directory
}

/** Errors are not caught: a partial list would remove files from the graph. */
async function walk(directory: string, subfolders: boolean): Promise<string[]> {
  const found: string[] = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) { if (subfolders) found.push(...await walk(path, subfolders)) }
    else if (entry.isFile() && EXTENSIONS.has(extname(entry.name).toLowerCase())) found.push(path)
  }
  return found
}

/** A file that is too large or unreadable gets a different hash, so that `read` reports the error. */
async function hashFile(path: string): Promise<string> {
  try {
    if ((await stat(path)).size > MAX_BYTES) return 'too-large'
    return createHash('sha256').update(await readFile(path)).digest('hex')
  } catch {
    return 'unreadable'
  }
}

export function createFileSource(): FileSource {
  return {
    async scan(input, subfolders = true) {
      const directory = await resolveDirectory(input)
      const files = []
      for (const path of (await walk(directory, subfolders)).sort()) files.push({ path, hash: await hashFile(path) })
      return { directory, files }
    },

    hash: hashFile,

    async original(path) {
      // A link that replaced the file must not give the content of a different file.
      if (await realpath(path) !== path) throw new Error('The file moved')
      return readFile(path)
    },

    async read(path) {
      if ((await stat(path)).size > MAX_BYTES) throw new Error('The file is larger than 20 MB')
      const bytes = await readFile(path)
      if (extname(path).toLowerCase() !== '.pdf') return [{ text: bytes.toString('utf8') }]
      const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: false })
      return text.map((page, i) => ({ text: page, page: i + 1 }))
    },
  }
}
