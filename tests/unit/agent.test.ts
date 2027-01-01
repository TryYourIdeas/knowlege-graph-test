import { describe, expect, test } from 'vitest'
import type { ChatEvent } from '../../apps/search/shared/types'
import { runAgent } from '../../apps/search/domain/agent'
import type { GraphRepository } from '#core/domain/ports'
import { fakeLlm, fakeTracer, reply, textBlock, toolUse } from './fakes'

const graph = {
  searchChunks: async () => [{ id: 'x-0', path: '/d/a.md', snippet: 'Ada' }],
  searchEntities: async () => { throw new Error('database down') },
  readChunks: async (ids: string[]) => ids.filter(id => id === 'x-0').map(id => ({ id, path: '/d/a.md', text: 'Ada wrote notes' })),
} as unknown as GraphRepository

const search = (id = 't1') => reply([toolUse('search_chunks', { query: 'Ada' }, id)])
const answer = (text: string) => reply([textBlock(text)], 'end_turn')

async function run(replies: Parameters<typeof fakeLlm>[0], history = [{ role: 'user' as const, content: 'Who is Ada?' }]) {
  const { llm, requests } = fakeLlm(replies)
  const events: ChatEvent[] = []
  await runAgent({ llm, graph, model: 'm' }, history, e => events.push(e))
  return { requests, events, done: events.find(e => e.type === 'done') }
}

describe('runAgent', () => {
  test('runs tools and returns a grounded answer with its sources', async () => {
    const first = reply([textBlock('Let me look.'), toolUse('search_chunks', { query: 'Ada' }, 'a'), toolUse('read_chunks', { ids: ['x-0'] }, 'b')])
    const { requests, events, done } = await run([first, answer('Ada wrote notes. [c:x-0]')])
    expect(events.map(e => e.type)).toEqual(['text', 'tool', 'tool', 'text', 'done'])
    expect(done).toEqual({
      type: 'done', grounded: true, answer: 'Ada wrote notes. [1]',
      sources: [{ n: 1, chunkId: 'x-0', path: '/d/a.md', text: 'Ada wrote notes' }],
    })
    const [, assistant, results] = requests[1]!.messages
    expect(assistant).toEqual({ role: 'assistant', content: first.content })
    expect(results).toMatchObject({ role: 'user', content: [{ tool_use_id: 'a' }, { tool_use_id: 'b' }] })
  })

  test.each([
    ['a repository error', toolUse('search_entities', { query: 'x' })],
    ['bad input', toolUse('search_chunks', { nope: 1 })],
    ['an unknown tool', toolUse('delete_all', {})],
  ])('returns an error result for %s', async (_name, call) => {
    const { requests } = await run([reply([call]), answer('I cannot find it.')])
    expect(requests[1]!.messages.at(-1)).toMatchObject({ content: [{ type: 'tool_result', is_error: true }] })
  })

  test('records one span for the question and one for each tool', async () => {
    const { tracer, spans } = fakeTracer()
    const { llm } = fakeLlm([reply([toolUse('search_chunks', { query: 'Ada' }), toolUse('delete_all', {}, 't2')]), answer('Ada wrote notes. [c:x-0]')])
    await runAgent({ llm, graph, model: 'm', tracer }, [{ role: 'user', content: 'Who is Ada?' }], () => {})
    expect(spans).toEqual([
      { kind: 'span', name: 'chat', input: 'Who is Ada?', output: 'Ada wrote notes. [1]' },
      { kind: 'tool', name: 'search_chunks', input: { query: 'Ada' }, output: [{ id: 'x-0', path: '/d/a.md', snippet: 'Ada' }] },
      {
        kind: 'tool', name: 'delete_all', input: {},
        output: { error: 'The tool failed', detail: 'Unknown tool: delete_all' }, failure: 'The tool failed: Unknown tool: delete_all',
      },
    ])
  })

  test.each([
    [['/d/a.md'], ['/d/a.md']],
    [[], undefined],
    [undefined, undefined],
  ])('gives the file scope %j to each graph query', async (files, scope) => {
    const seen: unknown[] = []
    const spy = {
      searchEntities: async (_q: string, _n: number, paths?: string[]) => { seen.push(paths); return [] },
      getRelationships: async (_e: string, _n: number, paths?: string[]) => { seen.push(paths); return [] },
      searchChunks: async (_q: string, _n: number, paths?: string[]) => { seen.push(paths); return [] },
      readChunks: async (ids: string[], paths?: string[]) => { seen.push(paths); return ids.map(id => ({ id, path: '/d/a.md', text: 't' })) },
    } as unknown as GraphRepository
    const calls = reply([
      toolUse('search_entities', { query: 'x' }, '1'), toolUse('get_relationships', { entity: 'x' }, '2'),
      toolUse('search_chunks', { query: 'x' }, '3'), toolUse('read_chunks', { ids: ['x-0'] }, '4'),
    ])
    const { llm } = fakeLlm([calls, answer('Yes. [c:x-0]')])
    await runAgent({ llm, graph: spy, model: 'm', files }, [{ role: 'user', content: 'q' }], () => {})
    // Four tools and the read of the cited source.
    expect(seen).toEqual(Array(5).fill(scope))
  })

  test.each([
    ['an answer that is not grounded', [answer('No idea.')], ['chat: The answer is not grounded']],
    ['a failed tool', [reply([toolUse('nope', {})]), answer('Yes. [c:x-0]')], ['nope: The tool failed: Unknown tool: nope', 'chat: The answer is not grounded']],
    ['a model that stops', [reply([], 'max_tokens')], ['chat: The model stopped without an answer (max_tokens)']],
  ])('marks %s as a failure', async (_name, replies, failures) => {
    const { tracer, spans } = fakeTracer()
    const { llm } = fakeLlm(replies)
    await runAgent({ llm, graph: {} as GraphRepository, model: 'm', tracer }, [{ role: 'user', content: 'q' }], () => {})
    expect(spans.filter(s => s.failure).map(s => `${s.name}: ${s.failure}`).sort()).toEqual([...failures].sort())
  })

  test('keeps a bracketed number that a tool result contains', async () => {
    const noted = { ...graph, searchChunks: async () => [{ id: 'x-0', path: '/d/a.md', snippet: 'See note [12].' }] } as GraphRepository
    const { llm } = fakeLlm([search(), answer('See note [12]. [c:x-0]')])
    const events: ChatEvent[] = []
    await runAgent({ llm, graph: noted, model: 'm' }, [{ role: 'user', content: 'q' }], e => events.push(e))
    expect(events.at(-1)).toMatchObject({ answer: 'See note [12]. [1]' })
  })

  test('is not grounded without a citation of a retrieved chunk', async () => {
    const { done } = await run([search(), answer('Ada was born in 1815. [c:zz-9]')])
    expect(done).toMatchObject({ grounded: false, sources: [] })
  })

  // Some model servers ignore tool_choice "none". A plain request gives the model nothing to call.
  test('makes call 10 a plain request with the question and all results', async () => {
    const history = [
      { role: 'user' as const, content: 'Who is Ada?' }, { role: 'assistant' as const, content: 'A writer.' },
      { role: 'user' as const, content: 'What did she write?' },
    ]
    const { requests, done } = await run([...Array.from({ length: 9 }, (_, i) => search(`t${i}`)), answer('Notes. [c:x-0]')], history)
    expect(requests).toHaveLength(10)
    expect(requests[8]!.tool_choice).toEqual({ type: 'auto' })
    const last = requests[9]!
    expect(last).not.toHaveProperty('tools')
    expect(last).not.toHaveProperty('tool_choice')
    expect(last.system).toBe(requests[0]!.system)
    expect(last.messages).toHaveLength(1)
    const text = last.messages[0]!.content as string
    expect(last.messages[0]!.role).toBe('user')
    expect(text).toContain('Question: Who is Ada?\nAnswer: A writer.\n\nResults of the searches:')
    expect(text.match(/search_chunks \{"query":"Ada"\}: \[\{"id":"x-0"/g)).toHaveLength(9)
    // A small model answers what it reads last. The question must not be before the long results.
    expect(text).toMatch(/You cannot search any more\..*\[c:<chunk id>\]\.\n\nQuestion: What did she write\?$/)
    expect(done).toMatchObject({ grounded: true })
  })

  test('does not make call 11 when the model still asks for a tool', async () => {
    const { requests, events } = await run(Array.from({ length: 10 }, (_, i) => search(`t${i}`)))
    expect(requests).toHaveLength(10)
    expect(events.at(-1)).toEqual({ type: 'error', message: 'The model used all 10 calls and gave no answer' })
  })

  test.each(['refusal', 'max_tokens'] as const)('emits an error on %s and runs no tool', async (stop) => {
    const { events } = await run([reply([toolUse('search_chunks', { query: 'Ada' })], stop)])
    expect(events).toEqual([{ type: 'error', message: expect.stringContaining(stop) }])
  })

  test('sends at most the last 10 messages and starts with a user message', async () => {
    const history = Array.from({ length: 13 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user', content: `m${i}` }))
    const { requests } = await run([answer('x')], history)
    const sent = requests[0]!.messages
    expect(sent.length).toBeLessThanOrEqual(10)
    expect(sent[0]!.role).toBe('user')
    expect(sent.at(-1)!.content).toBe('m12')
  })
})
