import { createHash, randomUUID } from 'node:crypto'
import { access, chmod, copyFile, mkdir, readFile, realpath, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { OriginalStore } from '../domain/ports'

/** The copies of the imported files. The name of a copy does not show the path of its file. Only the owner can read them. */
export function createOriginalStore(dir: string): OriginalStore {
  const copy = (path: string) => join(dir, createHash('sha256').update(path).digest('hex'))
  return {
    async save(path) {
      // A link that replaced the file must not give the content of a different file.
      // This is outside the `try`: an absent file keeps its ENOENT code.
      if (await realpath(path) !== path) throw new Error('The file moved')
      // Each save has its own temporary file. A reader never gets a half-written copy.
      const temporary = `${copy(path)}.${randomUUID()}.tmp`
      try {
        await mkdir(dir, { recursive: true })
        await chmod(dir, 0o700)
        // The content does not go into memory, so the size of the file has no effect on it.
        await copyFile(path, temporary)
        await chmod(temporary, 0o600)
        await rename(temporary, copy(path))
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => {})
        // No code, so that a problem with the copy folder does not look like a deleted file.
        throw new Error(`The copy of the file cannot be saved: ${(error as Error).message}`)
      }
    },
    read: path => readFile(copy(path)),
    has: path => access(copy(path)).then(() => true, () => false),
    async remove(paths) {
      await Promise.all(paths.map(path => rm(copy(path), { force: true })))
    },
  }
}
