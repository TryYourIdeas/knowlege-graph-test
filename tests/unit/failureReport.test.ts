import { describe, expect, test } from 'vitest'
import { createFailureReporter } from '../../apps/search/domain/failureReport'
import type { Failure, FailureSource, ReportStore } from '../../apps/search/domain/ports'
import { fakeLlm, reply, textBlock, toolUse } from './fakes'

const failure: Failure = { time: '2026-12-27T10:00:00.000Z', name: 'search_chunks', reason: 'The tool failed:\nboom', traceId: 't-1' }
const now = () => new Date('2026-12-27T12:00:00.000Z')

function setup(options: { failures?: Failure[]; lastRun?: string; replies?: Parameters<typeof fakeLlm>[0]; sourceError?: Error } = {}) {
  const periods: [string, string][] = []
  const written: [string, string][] = []
  const runs: string[] = []
  const read: string[] = []
  const source: FailureSource = {
    async failures(from, to) {
      if (options.sourceError) throw options.sourceError
      periods.push([from.toISOString(), to.toISOString()])
      return options.failures ?? [failure]
    },
    async trace(traceId) {
      read.push(traceId)
      return [{ name: 'chat', input: 'q'.repeat(5000), output: 'a', error: 'boom' }]
    },
  }
  const store: ReportStore = {
    lastRun: async () => options.lastRun,
    setLastRun: async (time) => { runs.push(time) },
    write: async (name, text) => { written.push([name, text]) },
  }
  const { llm, requests } = fakeLlm(options.replies ?? [reply([textBlock('The tool is broken.')], 'end_turn')])
  const run = createFailureReporter({ source, store, llm, model: 'm', now })
  return { run, periods, written, runs, read, requests }
}

const toolResults = (request: { messages: { content: unknown }[] }) => JSON.stringify(request.messages.at(-1)!.content)

describe('failure report', () => {
  // Spans reach Langfuse a short time after they end.
  test.each([
    [undefined, '2026-12-20T11:58:00.000Z'],
    ['2026-12-27T11:00:00.000Z', '2026-12-27T11:00:00.000Z'],
    ['2026-01-01T00:00:00.000Z', '2026-12-20T11:58:00.000Z'],
  ])('covers the time since the last run %s, to a maximum of 7 days', async (lastRun, from) => {
    const { run, periods, runs } = setup({ lastRun, failures: [] })
    await run()
    expect(periods).toEqual([[from, '2026-12-27T11:58:00.000Z']])
    expect(runs).toEqual(['2026-12-27T11:58:00.000Z'])
  })

  test('writes no report and calls no model without failures', async () => {
    const { run, written, requests } = setup({ failures: [] })
    await run()
    expect(written).toEqual([])
    expect(requests).toEqual([])
  })

  test('writes the count, the analysis and one line for each failure', async () => {
    const { run, written } = setup()
    await run()
    expect(written).toEqual([['2026-12-27T11-58-00Z.md', `# Failures from 2026-12-20T11:58:00.000Z to 2026-12-27T11:58:00.000Z

Failures: 1

## Analysis

The tool is broken.

## All failures

- 2026-12-27T10:00:00.000Z, search_chunks: The tool failed: boom (trace t-1)
`]])
  })

  test('lets the model read the failures and only their traces', async () => {
    const { run, requests, read } = setup({
      replies: [
        reply([toolUse('list_failures', {}, '1')]),
        reply([toolUse('read_trace', { traceId: 't-1' }, '2'), toolUse('read_trace', { traceId: 'other' }, '3')]),
        reply([textBlock('Done.')], 'end_turn'),
      ],
    })
    await run()
    expect(toolResults(requests[1]!)).toContain('t-1')
    expect(read).toEqual(['t-1'])
    expect(toolResults(requests[2]!)).toContain('This trace is not in the list of failures')
    // Long texts are cut, so that the context of a small model is sufficient.
    expect(toolResults(requests[2]!).length).toBeLessThan(3000)
  })

  test('writes the list when the model gives no analysis', async () => {
    const { run, written, runs } = setup({ replies: [reply([], 'max_tokens')] })
    await run()
    expect(written[0]![1]).toContain('The agent gave no analysis. The model stopped without an answer (max_tokens).')
    expect(written[0]![1]).toContain('(trace t-1)')
    expect(runs).toHaveLength(1)
  })

  test.each([
    ['the source', { sourceError: new Error('down') }],
    ['the model', { replies: [] }],
  ])('keeps the period for the next run when %s does not respond', async (_name, options) => {
    const { run, written, runs } = setup(options)
    await expect(run()).rejects.toThrow()
    expect(written).toEqual([])
    expect(runs).toEqual([])
  })
})
