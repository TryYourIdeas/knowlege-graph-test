import { createHash } from 'node:crypto'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { OriginalStore } from '../domain/ports'

/** The copies of the imported files. The name of a copy does not show the path of its file. */
export function createOriginalStore(dir: string): OriginalStore {
  const copy = (path: string) => join(dir, createHash('sha256').update(path).digest('hex'))
  return {
    async save(path, bytes) {
      await mkdir(dir, { recursive: true })
      // A reader must not get a half-written copy.
      await writeFile(`${copy(path)}.tmp`, bytes)
      await rename(`${copy(path)}.tmp`, copy(path))
    },
    read: path => readFile(copy(path)),
    has: path => access(copy(path)).then(() => true, () => false),
    async remove(paths) {
      await Promise.all(paths.map(path => rm(copy(path), { force: true })))
    },
  }
}
