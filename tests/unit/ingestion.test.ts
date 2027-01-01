import { describe, expect, test } from 'vitest'
import { BusyError, createIngestionService, DirectoryError } from '../../apps/importer/domain/ingestion'
import { NoGraphError } from '../../apps/importer/domain/extraction'
import { fakeTracer } from './fakes'
import { Unavailable, type Extraction, type GraphRepository, type OriginalStore, type PendingFile, type Tracer } from '#core/domain/ports'
import type { FileSource } from '../../apps/importer/domain/ports'

const nothing: Extraction = { entities: [], relationships: [] }

function setup(options: {
  indexed?: { path: string; hash: string; status?: 'indexed' | 'failed'; title?: string }[]
  disk?: Record<string, string>
  extract?: (text: string) => Promise<Extraction>
  scanError?: Error
  onRead?: () => void
  onSave?: () => void
  queue?: (Partial<PendingFile> & { path: string })[]
  missing?: string[]
  tracer?: Tracer
  copies?: string[]
  copyError?: string
  listed?: () => void
  pauseMs?: number
  onWait?: (service: { state: () => { current?: unknown } }) => void
  summarize?: (text: string, topics: string[]) => Promise<{ title: string; topics: string[] }>
} = {}) {
  const calls = { extracted: [] as string[], replaced: [] as string[], failed: [] as [string, string][], removed: [] as string[], summaries: [] as [string, string][], scanned: [] as boolean[] }
  const disk = options.disk ?? {}
  const queue: PendingFile[] = (options.queue ?? []).map(f => ({ directory: '/a/b', hash: `hash:${disk[f.path]}`, starts: 0, ...f }))
  const waits: number[] = []
  const copies = new Set(options.copies)
  const events: string[] = []
  const originals: OriginalStore = {
    async save(path) {
      if (options.missing?.includes(path)) throw Object.assign(new Error('no such file'), { code: 'ENOENT' })
      if (options.copyError === path) throw new Error('The copy of the file cannot be saved: read-only file system')
      events.push(`copy ${path}`)
      copies.add(path)
    },
    read: async () => Buffer.from(''),
    has: async path => copies.has(path),
    remove: async (paths) => { for (const path of paths) copies.delete(path) },
  }
  const graph = {
    async enqueue(found: Omit<PendingFile, 'starts'>[]) {
      const added = found.filter(f => !queue.some(q => q.path === f.path))
      queue.push(...added.map(f => ({ ...f, starts: 0 })))
      return added.length
    },
    nextPending: async () => queue[0] && { ...queue[0] },
    countPending: async () => queue.length,
    changeStarts: async (path: string, by: number) => { queue.find(q => q.path === path)!.starts += by },
    dequeue: async (path: string) => { const i = queue.findIndex(q => q.path === path); if (i >= 0) queue.splice(i, 1) },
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
    read: async (path) => {
      options.onRead?.()
      if (options.missing?.includes(path)) throw Object.assign(new Error('no such file'), { code: 'ENOENT' })
      return [{ text: disk[path]! }]
    },
    hash: async path => `hash:${disk[path]}`,
  }
  const service = createIngestionService({
    graph,
    files,
    originals,
    now: () => 'now',
    wait: async (ms) => { waits.push(ms); events.push(`wait ${ms}`); options.onWait?.(service) },
    pauseMs: options.pauseMs,
    tracer: options.tracer,
    summarize: options.summarize,
    extract: async (text) => {
      calls.extracted.push(text)
      events.push('extract')
      return options.extract ? options.extract(text) : nothing
    },
  })
  const run = async (dir = '/a/b') => { await service.start(dir); await service.idle() }
  return { service, calls, run, queue, waits, copies, events }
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

  test.each([
    ['passages without graph data', { extract: async (text: string) => { if (text.includes('y')) throw new NoGraphError('refusal'); return nothing } }, '1 of 2 passages have no graph data.'],
    ['a file without a title', { summarize: async () => { throw new Error('no tool call') } }, 'No title or topics: no tool call'],
  ])('marks %s as a failure', async (_name, options, failure) => {
    const { tracer, spans } = fakeTracer()
    const { run } = setup({ disk: { '/a/b/x.md': `${'x'.repeat(1990)}\n\n${'y'.repeat(100)}` }, tracer, ...options })
    await run()
    expect(spans.map(s => s.failure)).toEqual([expect.stringContaining(failure)])
  })

  test('marks a file that stopped the application as a failure', async () => {
    const { tracer, spans } = fakeTracer()
    const { service } = setup({ disk: { '/a/b/x.md': 'x' }, queue: [{ path: '/a/b/x.md', starts: 3 }], tracer })
    await service.resume()
    await service.idle()
    expect(spans.map(s => s.failure)).toEqual(['The application stopped 3 times during the import of this file'])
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
      { kind: 'span', name: 'ingest-file', input: '/a/b/bad.md', output: { error: 'boom' }, failure: 'boom' },
      { kind: 'span', name: 'ingest-file', input: '/a/b/good.md', output: { passages: 1, withoutGraphData: 0 } },
    ])
  })

  test('removes nothing when the scan fails', async () => {
    const { service, calls } = setup({ scanError: new Error('EACCES'), indexed: [{ path: '/a/b/x.md', hash: 'h' }] })
    await expect(service.start('/a/b')).rejects.toThrow('EACCES')
    expect(calls.removed).toEqual([])
    expect(service.state()).toMatchObject({ running: false, error: 'EACCES' })
  })
  function gate() {
    let release!: () => void
    const promise = new Promise<void>((resolve) => { release = resolve })
    return { promise, release }
  }

  test('adds files to the queue while a job runs, each file one time', async () => {
    const block = gate()
    const disk: Record<string, string> = { '/a/b/x.md': 'x' }
    const { service, calls } = setup({ disk, extract: async () => { await block.promise; return nothing } })
    await service.start('/a/b')
    disk['/a/b/y.md'] = 'y'
    await service.start('/a/b')
    expect(service.state()).toMatchObject({ running: true, total: 2, done: 0 })
    await expect(service.remove(['/a/b/x.md'])).rejects.toThrow(BusyError)
    block.release()
    await service.idle()
    expect(calls.replaced).toEqual(['/a/b/x.md', '/a/b/y.md'])
    expect(service.state()).toMatchObject({ running: false, total: 2, done: 2 })
    await service.remove(['/a/b/x.md'])
  })

  test('continues the queue after a restart', async () => {
    const { service, calls, queue } = setup({ disk: { '/a/b/x.md': 'x', '/a/b/y.md': 'y' }, queue: [{ path: '/a/b/x.md' }, { path: '/a/b/y.md', starts: 2 }] })
    await service.resume()
    expect(service.state()).toMatchObject({ running: true, total: 2 })
    await service.idle()
    expect(calls.replaced).toEqual(['/a/b/x.md', '/a/b/y.md'])
    expect(queue).toEqual([])
  })

  test('fails a file that stopped the application 3 times', async () => {
    const { service, calls, queue } = setup({ disk: { '/a/b/x.md': 'x' }, queue: [{ path: '/a/b/x.md', starts: 3 }] })
    await service.resume()
    await service.idle()
    expect(calls.failed).toEqual([['/a/b/x.md', 'The application stopped 3 times during the import of this file']])
    expect(calls.extracted).toEqual([])
    expect(queue).toEqual([])
  })

  test('does not process a queued file that is already in the graph', async () => {
    const { service, calls, queue } = setup({ disk: { '/a/b/x.md': 'x' }, indexed: [{ path: '/a/b/x.md', hash: 'hash:x' }], queue: [{ path: '/a/b/x.md' }] })
    await service.resume()
    await service.idle()
    expect(calls).toMatchObject({ extracted: [], replaced: [] })
    expect(queue).toEqual([])
  })

  test('removes a queued file that is not on the disk', async () => {
    const { service, calls, queue } = setup({ queue: [{ path: '/a/b/x.md' }], missing: ['/a/b/x.md'] })
    await service.resume()
    await service.idle()
    expect(calls).toMatchObject({ removed: ['/a/b/x.md'], failed: [] })
    expect(queue).toEqual([])
  })

  test('keeps a file in the queue and tries again when the endpoint does not respond', async () => {
    let down = 2
    const seen: (string | undefined)[] = []
    const context = setup({
      disk: { '/a/b/x.md': 'x' },
      extract: async () => {
        seen.push(context.service.state().error)
        if (down-- > 0) throw new Unavailable('Connection error.')
        return nothing
      },
    })
    await context.run()
    expect(context.waits).toEqual([60_000, 60_000])
    expect(context.calls.failed).toEqual([])
    expect(context.calls.replaced).toEqual(['/a/b/x.md'])
    expect(seen[1]).toBe('Connection error. The application tries again in 60 seconds.')
    expect(context.service.state().error).toBeUndefined()
  })

  test('does not count a start when the application stops normally', async () => {
    const block = gate()
    const { service, queue } = setup({ disk: { '/a/b/x.md': 'x' }, extract: async () => { await block.promise; return nothing } })
    await service.start('/a/b')
    await new Promise(resolve => setTimeout(resolve))
    expect(queue[0]!.starts).toBe(1)
    await service.stop()
    expect(queue[0]!.starts).toBe(0)
    block.release()
  })

  test('rejects an import while a removal runs', async () => {
    const { service } = setup({ disk: { '/a/b/x.md': 'x' } })
    const removal = service.remove(['/a/b/x.md'])
    await expect(service.start('/a/b')).rejects.toThrow(BusyError)
    await removal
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
    await service.resume()
    expect(service.state()).toMatchObject({ running: true, total: 1, done: 0 })
    await expect(service.remove(['/a/b/old.md'])).rejects.toThrow(BusyError)
    release()
    await service.idle()
    expect(calls.summaries).toEqual([['/a/b/old.md', 'stored text of /a/b/old.md | History']])
    expect(calls.extracted).toEqual([])
    expect(service.state()).toMatchObject({ running: false, done: 1, revision: 0 })
  })

  test('starts no job when each file has a title', async () => {
    const { service } = setup({ indexed: [{ path: '/a/b/done.md', hash: 'h', title: 'Done' }], summarize })
    await service.resume()
    expect(service.state()).toMatchObject({ running: false, total: 0 })
    await service.remove(['/a/b/done.md'])
  })
})

describe('file copies', () => {
  const x = '/a/b/x.md'

  test('saves the copy before the extraction', async () => {
    const { run, events } = setup({ disk: { [x]: 'x' } })
    await run()
    expect(events).toEqual([`copy ${x}`, 'extract'])
  })

  test('a file that fails has a copy', async () => {
    const { run, calls, copies } = setup({ disk: { [x]: 'x' }, extract: async () => { throw new NoGraphError('no graph') } })
    await run()
    expect(calls.failed).toHaveLength(1)
    expect([...copies]).toEqual([x])
  })

  test('if the copy cannot be saved, the file is failed and the next file is imported', async () => {
    const { run, calls } = setup({ disk: { [x]: 'x', '/a/b/y.md': 'y' }, copyError: x })
    await run()
    expect(calls.failed).toEqual([[x, 'The copy of the file cannot be saved: read-only file system']])
    expect(calls.replaced).toEqual(['/a/b/y.md'])
  })

  test('a removal and a file that is gone from the disk delete the copy', async () => {
    const indexed = [{ path: x, hash: 'hash:x' }, { path: '/a/b/y.md', hash: 'hash:y' }]
    const { service, run, copies } = setup({ disk: { [x]: 'x' }, indexed, copies: [x, '/a/b/y.md'] })
    await run()
    expect([...copies]).toEqual([x])
    await service.remove([x])
    expect([...copies]).toEqual([])
  })

  test.each([
    ['saves a copy of an indexed file with the same hash', { hash: 'hash:x' }, [x]],
    ['does not save a copy of a changed file', { hash: 'hash:old' }, []],
    ['saves a copy of a failed file that is on the disk', { hash: '', status: 'failed' as const }, [x]],
  ])('backfill %s', async (_name, file, expected) => {
    const { service, copies } = setup({ disk: { [x]: 'x' }, indexed: [{ path: x, ...file }] })
    await service.backfill()
    expect([...copies]).toEqual(expected)
  })

  test('backfill does not save a copy of a file that was removed during the backfill', async () => {
    const indexed = [{ path: x, hash: 'hash:x' }]
    const { service, copies } = setup({ disk: { [x]: 'x' }, indexed })
    const done = service.backfill()
    indexed.length = 0
    await done
    expect([...copies]).toEqual([])
  })
})

describe('pause between two imports', () => {
  const disk = { '/a/b/one.md': 'one', '/a/b/two.md': 'two', '/a/b/three.md': 'three' }

  test('waits between two files, not before the first or after the last', async () => {
    const { run, events } = setup({ disk, pauseMs: 5000 })
    await run()
    expect(events).toEqual([
      'copy /a/b/one.md', 'extract', 'wait 5000',
      'copy /a/b/two.md', 'extract', 'wait 5000',
      'copy /a/b/three.md', 'extract',
    ])
  })

  test('shows the file that waits', async () => {
    const seen: unknown[] = []
    const { run } = setup({ disk, pauseMs: 5000, onWait: service => seen.push(service.state().current) })
    await run()
    expect(seen).toEqual([{ path: '/a/b/two.md', step: 'waiting' }, { path: '/a/b/three.md', step: 'waiting' }])
  })

  test('a file that did not change causes no wait', async () => {
    const { service, waits } = setup({
      disk,
      pauseMs: 5000,
      indexed: [{ path: '/a/b/two.md', hash: 'hash:two' }],
      queue: Object.keys(disk).map(path => ({ path })),
    })
    await service.resume()
    await service.idle()
    expect(waits).toEqual([5000])
  })

  test('a new job starts without a wait', async () => {
    const { run, waits } = setup({ disk: { '/a/b/one.md': 'one' }, pauseMs: 5000 })
    await run()
    await run()
    expect(waits).toEqual([])
  })

  test('without a pause time, no wait', async () => {
    const { run, waits } = setup({ disk, pauseMs: 0 })
    await run()
    expect(waits).toEqual([])
  })
})
