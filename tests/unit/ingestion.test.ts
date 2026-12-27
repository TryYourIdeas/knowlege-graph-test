import { describe, expect, test } from 'vitest'
import { BusyError, createIngestionService, DirectoryError } from '../../server/domain/ingestion'
import { NoGraphError } from '../../server/domain/extraction'
import { fakeTracer } from './fakes'
import type { Extraction, FileSource, GraphRepository, Tracer } from '../../server/domain/ports'

const nothing: Extraction = { entities: [], relationships: [] }

function setup(options: {
  indexed?: { path: string; hash: string; status?: 'indexed' | 'failed'; title?: string }[]
  disk?: Record<string, string>
  extract?: (text: string) => Promise<Extraction>
  scanError?: Error
  onRead?: () => void
  onSave?: () => void
  tracer?: Tracer
  summarize?: (text: string, topics: string[]) => Promise<{ title: string; topics: string[] }>
} = {}) {
  const calls = { extracted: [] as string[], replaced: [] as string[], failed: [] as [string, string][], removed: [] as string[], summaries: [] as [string, string][], scanned: [] as boolean[] }
  const disk = options.disk ?? {}
  const graph = {
    listFiles: async () => (options.indexed ?? []).map(f => ({ directory: '/a/b', addedAt: 'then', status: 'indexed' as const, ...f })),
    replaceDocument: async (doc: { path: string }) => { options.onSave?.(); calls.replaced.push(doc.path) },
    markFailed: async (doc: { path: string }, error: string) => { calls.failed.push([doc.path, error]) },
    removeDocuments: async (paths: string[]) => { calls.removed.push(...paths) },
    setSummary: async (path: string, summary: { title: string }) => { calls.summaries.push([path, summary.title]) },
    listTopics: async () => ['History'],
    textStart: async (path: string) => `stored text of ${path}`,
  } as unknown as GraphRepository
  const files: FileSource = {
    async scan(directory, subfolders) {
      calls.scanned.push(subfolders!)
      if (options.scanError) throw options.scanError
      return { directory, files: Object.keys(disk).map(path => ({ path, hash: `hash:${disk[path]}` })) }
    },
    read: async (path) => { options.onRead?.(); return [{ text: disk[path]! }] },
  }
  const service = createIngestionService({
    graph,
    files,
    now: () => 'now',
    tracer: options.tracer,
    summarize: options.summarize,
    extract: async (text) => {
      calls.extracted.push(text)
      return options.extract ? options.extract(text) : nothing
    },
  })
  const run = async (dir = '/a/b') => { await service.start(dir); await service.idle() }
  return { service, calls, run }
}

describe('ingestion', () => {
  test('does not process an unchanged file', async () => {
    const { run, calls } = setup({ disk: { '/a/b/x.md': 'x' }, indexed: [{ path: '/a/b/x.md', hash: 'hash:x' }] })
    await run()
    expect(calls).toMatchObject({ extracted: [], replaced: [], removed: [] })
  })
  test('processes a failed file again', async () => {
    const { run, calls } = setup({ disk: { '/a/b/x.md': 'x' }, indexed: [{ path: '/a/b/x.md', hash: 'hash:x', status: 'failed' }] })
    await run()
    expect(calls.replaced).toEqual(['/a/b/x.md'])
  })
  test('removes files that are gone, only below the scanned directory', async () => {
    const { run, calls } = setup({ indexed: [{ path: '/a/b/gone.md', hash: 'h' }, { path: '/a/bc/keep.md', hash: 'h' }] })
    await run()
    expect(calls.removed).toEqual(['/a/b/gone.md'])
  })
  // Without subfolders the scan does not see their files, so they must not count as gone.
  test('keeps the files of subfolders when it adds a directory without them', async () => {
    const { service, calls } = setup({ indexed: [{ path: '/a/b/gone.md', hash: 'h' }, { path: '/a/b/sub/keep.md', hash: 'h' }] })
    await service.start('/a/b', false)
    await service.idle()
    expect(calls.scanned).toEqual([false])
    expect(calls.removed).toEqual(['/a/b/gone.md'])
  })
  test('includes subfolders if nothing else is said', async () => {
    const { run, calls } = setup()
    await run()
    expect(calls.scanned).toEqual([true])
  })

  test('marks a file without text as failed', async () => {
    const { run, calls, service } = setup({ disk: { '/a/b/x.pdf': '  ' } })
    await run()
    expect(calls.failed).toEqual([['/a/b/x.pdf', 'No text found (scanned PDF?)']])
    expect(calls.replaced).toEqual([])
    expect(service.state()).toMatchObject({ running: false, total: 1, done: 1 })
  })
  test('continues after a file that fails', async () => {
    const { run, calls, service } = setup({
      disk: { '/a/b/bad.md': 'bad', '/a/b/good.md': 'good' },
      extract: async (text) => { if (text === 'bad') throw new Error('boom'); return nothing },
    })
    await run()
    expect(calls.failed).toEqual([['/a/b/bad.md', 'boom']])
    expect(calls.replaced).toEqual(['/a/b/good.md'])
    expect(service.state().failed).toEqual([{ path: '/a/b/bad.md', error: 'boom' }])
  })
  test('keeps a file when only some passages give no graph data', async () => {
    const { run, calls, service } = setup({
      disk: { '/a/b/x.md': 'word '.repeat(1000) },
      extract: (() => { let n = 0; return async () => { if (n++ === 1) throw new NoGraphError(); return nothing } })(),
    })
    await run()
    expect(calls.replaced).toEqual(['/a/b/x.md'])
    expect(calls.failed).toEqual([])
    expect(service.state().failed).toEqual([{ path: '/a/b/x.md', error: '1 of 3 passages have no graph data. Their text is searchable.' }])
  })
  test('fails a file when no passage gives graph data', async () => {
    const { run, calls } = setup({ disk: { '/a/b/x.md': 'x' }, extract: async () => { throw new NoGraphError() } })
    await run()
    expect(calls.failed).toEqual([['/a/b/x.md', 'The model returned no valid graph data']])
    expect(calls.replaced).toEqual([])
  })

  // I1: the page clears the chat when the revision changes.
  test.each([
    ['a new file', {}, 0],
    ['a changed file', { indexed: [{ path: '/a/b/x.md', hash: 'old' }] }, 1],
  ])('changes the revision for %s: %j', async (_name, options, revision) => {
    const { run, service } = setup({ disk: { '/a/b/x.md': 'x' }, ...options })
    await run()
    expect(service.state().revision).toBe(revision)
  })
  test('changes the revision when files are gone or removed, and keeps it for the next job', async () => {
    const { run, service } = setup({ indexed: [{ path: '/a/b/gone.md', hash: 'h' }] })
    await run()
    expect(service.state().revision).toBe(1)
    await service.remove(['/a/b/other.md'])
    expect(service.state().revision).toBe(2)
  })

  test('reports the file, the step and the passage count while it works', async () => {
    const seen: unknown[] = []
    const snapshot = () => { seen.push(structuredClone(service.state().current)) }
    const { run, service } = setup({
      disk: { '/a/b/x.md': 'word '.repeat(2000) },
      onRead: snapshot,
      onSave: snapshot,
      extract: async () => { snapshot(); return nothing },
    })
    await run()
    const path = '/a/b/x.md'
    const total = seen.length - 2
    expect(total).toBeGreaterThan(4)
    expect(seen[0]).toEqual({ path, step: 'reading' })
    expect(seen[1]).toEqual({ path, step: 'extracting', passages: { done: 0, total } })
    // The fifth passage starts after the first four are done.
    expect(seen[5]).toEqual({ path, step: 'extracting', passages: { done: 4, total } })
    expect(seen.at(-1)).toEqual({ path, step: 'saving' })
    expect(service.state().current).toBeUndefined()
  })

  test('records one span for each file that it processes', async () => {
    const { tracer, spans } = fakeTracer()
    const { run } = setup({
      tracer,
      disk: { '/a/b/bad.md': 'bad', '/a/b/good.md': 'good', '/a/b/same.md': 'same' },
      indexed: [{ path: '/a/b/same.md', hash: 'hash:same' }],
      extract: async (text) => { if (text === 'bad') throw new Error('boom'); return nothing },
    })
    await run()
    expect(spans).toEqual([
      { kind: 'span', name: 'ingest-file', input: '/a/b/bad.md', output: { error: 'boom' } },
      { kind: 'span', name: 'ingest-file', input: '/a/b/good.md', output: { passages: 1, withoutGraphData: 0 } },
    ])
  })

  test('removes nothing when the scan fails', async () => {
    const { service, calls } = setup({ scanError: new Error('EACCES'), indexed: [{ path: '/a/b/x.md', hash: 'h' }] })
    await expect(service.start('/a/b')).rejects.toThrow('EACCES')
    expect(calls.removed).toEqual([])
    expect(service.state()).toMatchObject({ running: false, error: 'EACCES' })
  })
  test('rejects a second job and a removal while a job runs', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const { service } = setup({ disk: { '/a/b/x.md': 'x' }, extract: async () => { await gate; return nothing } })
    await service.start('/a/b')
    await expect(service.start('/a/b')).rejects.toThrow(BusyError)
    await expect(service.remove(['/a/b/x.md'])).rejects.toThrow(BusyError)
    release()
    await service.idle()
    await service.remove(['/a/b/x.md'])
  })
  test('can start again after a directory error', async () => {
    const { service } = setup({ scanError: new DirectoryError('no') })
    await expect(service.start('x')).rejects.toThrow(DirectoryError)
    await expect(service.start('x')).rejects.toThrow(DirectoryError)
  })

  const summarize = async (text: string, topics: string[]) => ({ title: `${text} | ${topics}`, topics: [] })

  test('gives a new file a title from its text and the current topics', async () => {
    const { run, calls } = setup({ disk: { '/a/b/x.md': 'x' }, summarize })
    await run()
    expect(calls.summaries).toEqual([['/a/b/x.md', 'x | History']])
  })

  test('keeps a file as indexed when it gets no title', async () => {
    const { run, calls, service } = setup({ disk: { '/a/b/x.md': 'x' }, summarize: async () => { throw new Error('no') } })
    await run()
    expect(calls.failed).toEqual([])
    expect(service.state().failed).toEqual([{ path: '/a/b/x.md', error: 'No title or topics: no' }])
  })

  test('fills in only the indexed files without a title, in a job', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const { service, calls } = setup({
      indexed: [
        { path: '/a/b/old.md', hash: 'h' },
        { path: '/a/b/done.md', hash: 'h', title: 'Done' },
        { path: '/a/b/bad.md', hash: 'h', status: 'failed' },
      ],
      summarize: async (text, topics) => { await gate; return summarize(text, topics) },
    })
    await service.backfill()
    expect(service.state()).toMatchObject({ running: true, total: 1, done: 0 })
    await expect(service.start('/a/b')).rejects.toThrow(BusyError)
    release()
    await service.idle()
    expect(calls.summaries).toEqual([['/a/b/old.md', 'stored text of /a/b/old.md | History']])
    expect(calls.extracted).toEqual([])
    expect(service.state()).toMatchObject({ running: false, done: 1, revision: 0 })
  })

  test('starts no job when each file has a title', async () => {
    const { service } = setup({ indexed: [{ path: '/a/b/done.md', hash: 'h', title: 'Done' }], summarize })
    await service.backfill()
    expect(service.state()).toMatchObject({ running: false, total: 0 })
    await service.remove(['/a/b/done.md'])
  })
})
