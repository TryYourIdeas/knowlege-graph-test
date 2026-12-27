import type { JobState } from '../../shared/types'
import { NoGraphError } from './extraction'
import { createJobLock } from './jobs'
import { noTracer, type Chunk, type Extraction, type FileSource, type GraphRepository, type Summary, type Tracer } from './ports'
import { chunkPages } from './text'

export { BusyError } from './jobs'

export class DirectoryError extends Error {}

const CONCURRENT_CHUNKS = 4
/** The title and the topics come from the start of a file. */
const SUMMARY_CHARS = 6000

interface Deps {
  graph: GraphRepository
  files: FileSource
  extract: (text: string) => Promise<Extraction>
  now: () => string
  tracer?: Tracer
  summarize?: (text: string, topics: string[]) => Promise<Summary>
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createIngestionService({ graph, files, extract, now, tracer = noTracer, summarize }: Deps) {
  const acquire = createJobLock()
  let state: JobState = { running: false, total: 0, done: 0, failed: [], revision: 0 }
  let job = Promise.resolve()

  /** A passage without graph data stays searchable. A file where all passages fail is a failed file. */
  async function extractAll(path: string, chunks: Chunk[]) {
    let done = 0
    const report = () => { state.current = { path, step: 'extracting', passages: { done, total: chunks.length } } }
    report()
    const results: { chunk: Chunk; extraction: Extraction }[] = []
    const errors: NoGraphError[] = []
    async function one(chunk: Chunk) {
      try {
        return { chunk, extraction: await extract(chunk.text) }
      } catch (error) {
        if (!(error instanceof NoGraphError)) throw error
        errors.push(error)
        return { chunk, extraction: { entities: [], relationships: [] } }
      } finally {
        done++
        report()
      }
    }
    for (let i = 0; i < chunks.length; i += CONCURRENT_CHUNKS) {
      results.push(...await Promise.all(chunks.slice(i, i + CONCURRENT_CHUNKS).map(one)))
    }
    if (errors.length === chunks.length) throw errors[0]
    return { results, missed: errors.length }
  }

  /** A file without a title stays indexed. The next start tries again. */
  async function describe(path: string, text: string) {
    if (!summarize) return
    state.current = { path, step: 'describing' }
    try {
      await graph.setSummary(path, await summarize(text, await graph.listTopics()))
    } catch (error) {
      state.failed.push({ path, error: `No title or topics: ${message(error)}` })
    }
  }

  async function indexFile(directory: string, file: { path: string; hash: string }, known: boolean) {
    const doc = { path: file.path, directory, addedAt: now() }
    await tracer.span('span', 'ingest-file', file.path, async (output) => {
      try {
        state.current = { path: file.path, step: 'reading' }
        const chunks = chunkPages(file.path, await files.read(file.path))
        if (!chunks.length) throw new Error('No text found (scanned PDF?)')
        const { results, missed } = await extractAll(file.path, chunks)
        state.current = { path: file.path, step: 'saving' }
        await graph.replaceDocument({ ...doc, hash: file.hash }, results)
        if (missed) state.failed.push({ path: file.path, error: `${missed} of ${chunks.length} passages have no graph data. Their text is searchable.` })
        await describe(file.path, chunks.map(chunk => chunk.text).join('\n').slice(0, SUMMARY_CHARS))
        output({ passages: chunks.length, withoutGraphData: missed })
      } catch (error) {
        state.failed.push({ path: file.path, error: message(error) })
        output({ error: message(error) })
        await graph.markFailed(doc, message(error))
      }
    })
    // Old content of this file is gone now.
    if (known) state.revision++
  }

  async function ingest(directory: string, found: { path: string; hash: string }[], subfolders: boolean) {
    const indexed = await graph.listFiles()
    const onDisk = new Set(found.map(f => f.path))
    const prefix = directory.endsWith('/') ? directory : `${directory}/`
    // Without subfolders, the scan says nothing about the files in them.
    const scanned = (path: string) => path.startsWith(prefix) && (subfolders || !path.slice(prefix.length).includes('/'))
    const gone = indexed.filter(f => scanned(f.path) && !onDisk.has(f.path)).map(f => f.path)
    if (gone.length) {
      await graph.removeDocuments(gone)
      state.revision++
    }

    const unchanged = new Set(indexed.filter(f => f.status === 'indexed').map(f => `${f.path}\n${f.hash}`))
    const changed = found.filter(f => !unchanged.has(`${f.path}\n${f.hash}`))
    const known = new Set(indexed.filter(f => f.status === 'indexed').map(f => f.path))
    state.total = changed.length
    for (const file of changed) {
      await indexFile(directory, file, known.has(file.path))
      state.done++
    }
  }

  /** Runs `work` as the job, then releases the lock. */
  function run(work: Promise<void>, release: () => void) {
    job = work
      .catch((error) => { state.error = message(error) })
      .finally(() => { state.running = false; delete state.current; release() })
  }

  async function describeAll(paths: string[]) {
    for (const path of paths) {
      await tracer.span('span', 'describe-file', path, async () => describe(path, await graph.textStart(path, SUMMARY_CHARS)))
      state.done++
    }
  }

  return {
    state: (): JobState => state,

    /** Resolves when the running job ends. */
    idle: () => job,

    async start(input: string, subfolders = true) {
      const release = acquire()
      state = { running: true, total: 0, done: 0, failed: [], revision: state.revision }
      try {
        const { directory, files: found } = await files.scan(input, subfolders)
        state.directory = directory
        run(ingest(directory, found, subfolders), release)
      } catch (error) {
        state.running = false
        state.error = message(error)
        release()
        throw error
      }
    },

    /** Starts a job for the indexed files that have no title. It uses the stored text. */
    async backfill() {
      if (!summarize) return
      const release = acquire()
      try {
        const paths = (await graph.listFiles()).filter(f => f.status === 'indexed' && !f.title).map(f => f.path)
        if (!paths.length) return release()
        state = { running: true, total: paths.length, done: 0, failed: [], revision: state.revision }
        run(describeAll(paths), release)
      } catch (error) {
        release()
        throw error
      }
    },

    async remove(paths: string[]) {
      const release = acquire()
      try {
        await graph.removeDocuments(paths)
        state.revision++
      } finally {
        release()
      }
    },
  }
}
