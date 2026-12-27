import type { JobState } from '../../shared/types'
import { createJobLock } from './jobs'
import type { Chunk, Extraction, FileSource, GraphRepository } from './ports'
import { chunkPages } from './text'

export { BusyError } from './jobs'

export class DirectoryError extends Error {}

const CONCURRENT_CHUNKS = 4

interface Deps {
  graph: GraphRepository
  files: FileSource
  extract: (text: string) => Promise<Extraction>
  now: () => string
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createIngestionService({ graph, files, extract, now }: Deps) {
  const acquire = createJobLock()
  let state: JobState = { running: false, total: 0, done: 0, failed: [] }
  let job = Promise.resolve()

  async function extractAll(chunks: Chunk[]) {
    const results: { chunk: Chunk; extraction: Extraction }[] = []
    for (let i = 0; i < chunks.length; i += CONCURRENT_CHUNKS) {
      const batch = chunks.slice(i, i + CONCURRENT_CHUNKS)
      results.push(...await Promise.all(batch.map(async chunk => ({ chunk, extraction: await extract(chunk.text) }))))
    }
    return results
  }

  async function indexFile(directory: string, file: { path: string; hash: string }) {
    const doc = { path: file.path, directory, addedAt: now() }
    try {
      const chunks = chunkPages(file.path, await files.read(file.path))
      if (!chunks.length) throw new Error('No text found (scanned PDF?)')
      await graph.replaceDocument({ ...doc, hash: file.hash }, await extractAll(chunks))
    } catch (error) {
      state.failed.push({ path: file.path, error: message(error) })
      await graph.markFailed(doc, message(error))
    }
  }

  async function ingest(directory: string, found: { path: string; hash: string }[]) {
    const indexed = await graph.listFiles()
    const onDisk = new Set(found.map(f => f.path))
    const prefix = directory.endsWith('/') ? directory : `${directory}/`
    const gone = indexed.filter(f => f.path.startsWith(prefix) && !onDisk.has(f.path)).map(f => f.path)
    if (gone.length) await graph.removeDocuments(gone)

    const unchanged = new Set(indexed.filter(f => f.status === 'indexed').map(f => `${f.path}\n${f.hash}`))
    const changed = found.filter(f => !unchanged.has(`${f.path}\n${f.hash}`))
    state.total = changed.length
    for (const file of changed) {
      await indexFile(directory, file)
      state.done++
    }
  }

  return {
    state: (): JobState => state,

    /** Resolves when the running job ends. */
    idle: () => job,

    async start(input: string) {
      const release = acquire()
      state = { running: true, total: 0, done: 0, failed: [] }
      try {
        const { directory, files: found } = await files.scan(input)
        state.directory = directory
        job = ingest(directory, found)
          .catch((error) => { state.error = message(error) })
          .finally(() => { state.running = false; release() })
      } catch (error) {
        state.running = false
        state.error = message(error)
        release()
        throw error
      }
    },

    async remove(paths: string[]) {
      const release = acquire()
      try {
        await graph.removeDocuments(paths)
      } finally {
        release()
      }
    },
  }
}
