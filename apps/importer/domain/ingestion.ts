import { idleJob, type JobState } from '../shared/types'
import { NoGraphError } from './extraction'
import { BusyError, createMutex } from './jobs'
import { noTracer, Unavailable, type Chunk, type DocumentRef, type Extraction, type GraphRepository, type OriginalStore, type PendingFile, type Summary, type Tracer } from '#core/domain/ports'
import { chunkPages } from './chunks'
import type { FileSource } from './ports'

export { BusyError } from './jobs'

export class DirectoryError extends Error {}

const CONCURRENT_CHUNKS = 4
/** The title and the topics come from the start of a file. */
const SUMMARY_CHARS = 6000
/** A file that stops the application must not do this without end. */
const MAX_STARTS = 3
const RETRY_MS = 60_000

interface Deps {
  graph: GraphRepository
  files: FileSource
  originals: OriginalStore
  extract: (text: string) => Promise<Extraction>
  now: () => string
  tracer?: Tracer
  summarize?: (text: string, topics: string[]) => Promise<Summary>
  wait?: (ms: number) => Promise<unknown>
  /** The time between the end of one import and the start of the next one in a job. */
  pauseMs?: number
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createIngestionService({ graph, files, originals, extract, now, tracer = noTracer, summarize, pauseMs = 0, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }: Deps) {
  // Only one change of the graph at a time, also when the user adds a directory during a job.
  const exclusive = createMutex()
  let removing = false
  let inProgress: string | undefined
  /** The job imported a file, so the next import waits. */
  let imported = false
  /** Files that wait for a title. The queue has priority. */
  let untitled: string[] = []
  let state = idleJob()
  let job = Promise.resolve()

  /** Takes files out of the graph, with their copies. */
  async function drop(paths: string[]) {
    await graph.removeDocuments(paths)
    await originals.remove(paths).catch(error => console.error(error))
  }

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
      const summary = await summarize(text, await graph.listTopics())
      await exclusive(() => graph.setSummary(path, summary))
    } catch (error) {
      const reason = `No title or topics: ${message(error)}`
      state.failed.push({ path, error: reason })
      return reason
    }
  }

  async function fail(doc: DocumentRef, reason: string) {
    state.failed.push({ path: doc.path, error: reason })
    await exclusive(() => graph.markFailed(doc, reason))
  }

  async function indexFile({ path, directory, hash }: PendingFile, known: boolean) {
    const doc = { path, directory, addedAt: now() }
    await tracer.span('span', 'ingest-file', path, async (output) => {
      try {
        state.current = { path, step: 'reading' }
        await originals.save(path)
        const chunks = chunkPages(path, await files.read(path))
        if (!chunks.length) throw new Error('No text found (scanned PDF?)')
        const { results, missed } = await extractAll(path, chunks)
        state.current = { path, step: 'saving' }
        await exclusive(() => graph.replaceDocument({ ...doc, hash }, results))
        const partial = missed ? `${missed} of ${chunks.length} passages have no graph data. Their text is searchable.` : ''
        if (partial) state.failed.push({ path, error: partial })
        const undescribed = await describe(path, chunks.map(chunk => chunk.text).join('\n').slice(0, SUMMARY_CHARS))
        output({ passages: chunks.length, withoutGraphData: missed }, [partial, undescribed].filter(Boolean).join(' ') || undefined)
      } catch (error) {
        // The file stays in the queue and in the graph.
        if (error instanceof Unavailable) throw error
        const gone = (error as NodeJS.ErrnoException).code === 'ENOENT'
        const reason = message(error)
        // A file that the user deleted is not a failure.
        output({ error: reason }, gone ? undefined : reason)
        if (gone) await exclusive(() => drop([path]))
        else await fail(doc, reason)
      }
    })
    // Old content of this file is gone now.
    if (known) state.revision++
  }

  /** Marks a file as failed that stopped the application too many times. */
  async function giveUp({ path, directory }: PendingFile, known: boolean) {
    const reason = `The application stopped ${MAX_STARTS} times during the import of this file`
    await tracer.span('span', 'ingest-file', path, async output => output({ error: reason }, reason))
    await fail({ path, directory, addedAt: now() }, reason)
    if (known) state.revision++
  }

  async function pauseAfterImport(nextPath: string) {
    if (!imported || !pauseMs) return
    state.current = { path: nextPath, step: 'waiting' }
    await wait(pauseMs)
    imported = false
  }

  /** Imports one file. It counts the start, so that a stop of the application during the import shows. */
  async function importFile(item: PendingFile, known: boolean) {
    // Before the count of starts: a stop during the pause is not a fault of the file.
    await pauseAfterImport(item.path)
    await graph.changeStarts(item.path, 1)
    inProgress = item.path
    try {
      await indexFile(item, known)
      imported = true
    } catch (error) {
      // An outage is not the fault of the file.
      await graph.changeStarts(item.path, -1).catch(() => {})
      throw error
    } finally {
      inProgress = undefined
    }
  }

  async function processFile(item: PendingFile) {
    const indexed = (await graph.listFiles()).find(f => f.path === item.path && f.status === 'indexed')
    if (item.starts >= MAX_STARTS) await giveUp(item, !!indexed)
    else if (indexed?.hash !== item.hash) await importFile(item, !!indexed)
    await graph.dequeue(item.path, item.hash)
  }

  async function describeFile(path: string) {
    await tracer.span('span', 'describe-file', path, async (output) => {
      const reason = await describe(path, await graph.textStart(path, SUMMARY_CHARS))
      if (reason) output({ error: reason }, reason)
    })
  }

  /** Processes the queue, then the files without a title. */
  async function work() {
    for (;;) {
      try {
        // The decision to stop must not overlap with an addition to the queue.
        const item = await exclusive(async () => {
          const next = await graph.nextPending()
          if (!next && !untitled.length) state.running = false
          return next
        })
        if (!state.running) return
        if (item) await processFile(item)
        else {
          await describeFile(untitled[0]!)
          untitled.shift()
        }
        delete state.error
        state.done++
      } catch (error) {
        if (!(error instanceof Unavailable)) throw error
        state.error = `${message(error)} The application tries again in ${RETRY_MS / 1000} seconds.`
        delete state.current
        await wait(RETRY_MS)
      }
    }
  }

  function startWorker() {
    state.running = true
    imported = false
    job = work()
      .catch((error) => { state.error = message(error) })
      .finally(() => { state.running = false; delete state.current })
  }

  /** Removes the files that are gone and puts the new and changed files in the queue. */
  async function add(directory: string, found: { path: string; hash: string }[], subfolders: boolean) {
    const indexed = await graph.listFiles()
    const onDisk = new Set(found.map(f => f.path))
    const prefix = directory.endsWith('/') ? directory : `${directory}/`
    // Without subfolders, the scan says nothing about the files in them.
    const scanned = (path: string) => path.startsWith(prefix) && (subfolders || !path.slice(prefix.length).includes('/'))
    const gone = indexed.filter(f => scanned(f.path) && !onDisk.has(f.path)).map(f => f.path)
    if (gone.length) await drop(gone)

    const unchanged = new Set(indexed.filter(f => f.status === 'indexed').map(f => `${f.path}\n${f.hash}`))
    const changed = found.filter(f => !unchanged.has(`${f.path}\n${f.hash}`)).map(f => ({ ...f, directory }))
    const added = await graph.enqueue(changed)
    if (!state.running) state = idleJob(state.revision)
    state.directory = directory
    state.total += added
    if (gone.length) state.revision++
    if (!state.running) startWorker()
  }

  return {
    state: (): JobState => state,

    /** Resolves when the running job ends. */
    idle: () => job,

    /** Scans the directory and adds its files to the queue. A job that runs takes them too. */
    async start(input: string, subfolders = true) {
      if (removing) throw new BusyError()
      try {
        const { directory, files: found } = await files.scan(input, subfolders)
        await exclusive(() => add(directory, found, subfolders))
      } catch (error) {
        if (!state.running) state.error = message(error)
        throw error
      }
    },

    /** Call one time at the start of the application. It continues the queue of the last run. */
    async resume() {
      await exclusive(async () => {
        const pending = await graph.countPending()
        untitled = summarize
          ? (await graph.listFiles()).filter(f => f.status === 'indexed' && !f.title).map(f => f.path)
          : []
        if (!pending && !untitled.length) return
        state = { ...idleJob(state.revision), total: pending + untitled.length }
        startWorker()
      })
    },

    /** Makes the copies that do not exist, for files that the disk did not change. */
    async backfill() {
      for (const { path } of await graph.listFiles()) {
        await exclusive(async () => {
          try {
            if (await originals.has(path)) return
            // A removal can occur between two files.
            const file = (await graph.listFiles()).find(f => f.path === path)
            if (!file || (file.status === 'indexed' && await files.hash(path) !== file.hash)) return
            await originals.save(path)
          } catch (error) {
            console.error(`No copy of ${path}: ${message(error)}`)
          }
        })
      }
    },

    /** Call before a normal stop. The file in progress then does not count as a failed start. */
    async stop() {
      if (inProgress) await graph.changeStarts(inProgress, -1)
    },

    async remove(paths: string[]) {
      if (state.running || removing) throw new BusyError()
      removing = true
      try {
        await exclusive(() => drop(paths))
        state.revision++
      } finally {
        removing = false
      }
    },
  }
}
