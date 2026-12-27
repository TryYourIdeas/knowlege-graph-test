// The real Anthropic SDK and the real tracing packages, with a stand-in LLM and an exporter in memory.
import type { AddressInfo } from 'node:net'
import { ExportResultCode } from '@opentelemetry/core'
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { createLlmClient } from '../../server/infrastructure/llm'
import { startTracing, untraced } from '../../server/infrastructure/tracing'
import { server } from '../e2e/fakeLlm'

const spans: ReadableSpan[] = []
const exporter: SpanExporter = {
  export(batch, done) { spans.push(...batch); done({ code: ExportResultCode.SUCCESS }) },
  shutdown: async () => {},
}
let tracing: ReturnType<typeof startTracing>
let baseUrl: string

beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  tracing = startTracing({ baseUrl: 'http://127.0.0.1:1', publicKey: 'pk-lf-x', secretKey: 'sk-lf-x' }, exporter)
})
const flush = () => tracing.flush()
afterAll(async () => { await tracing.shutdown(); server.close() })

test('puts plain and streamed model calls below the span of the application', async () => {
  const llm = createLlmClient({ baseUrl, apiKey: 'llm-secret', ingestModel: 'i', searchModel: 's' })
  const params = { model: 'stand-in', max_tokens: 5, messages: [{ role: 'user' as const, content: 'Who is Ada?' }] }
  await tracing.tracer.span('span', 'chat', 'Who is Ada?', async (output) => {
    await llm.create(params)
    await llm.stream(params, () => {})
    await tracing.tracer.span('tool', 'search_chunks', { query: 'Ada' }, async () => {})
    output('done')
  })
  await expect(tracing.tracer.span('span', 'broken', 1, async () => { throw new Error('boom') })).rejects.toThrow('boom')
  await flush()

  const chat = spans.find(s => s.name === 'chat')!
  const children = spans.filter(s => s.parentSpanContext?.spanId === chat.spanContext().spanId)
  expect(children).toHaveLength(3)
  const calls = children.filter(s => s.name !== 'search_chunks')
  for (const call of calls) {
    const attributes = JSON.stringify(call.attributes)
    expect(attributes).toContain('Who is Ada?')
    expect(attributes).toContain('search_chunks')
    expect(attributes).toContain('stand-in')
  }
  expect(chat.attributes['langfuse.observation.output']).toBe('done')
  expect(spans.find(s => s.name === 'broken')!.attributes['langfuse.observation.level']).toBe('ERROR')
  expect(JSON.stringify(spans.map(s => s.attributes))).not.toContain('llm-secret')
})

// The instrumentation writes some attributes for each message. OpenTelemetry drops attributes above 128 by default.
test('keeps the token counts and the output of a call with a long history', async () => {
  const llm = createLlmClient({ baseUrl, apiKey: 'k', ingestModel: 'i', searchModel: 's' })
  const messages = Array.from({ length: 101 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: `message ${i}` }))
  spans.length = 0
  await llm.create({ model: 'stand-in', max_tokens: 5, messages })
  await flush()
  const [call] = spans
  expect(call!.droppedAttributesCount).toBe(0)
  expect(call!.attributes['llm.token_count.prompt']).toBe(1)
  expect(call!.attributes['output.value']).toBeDefined()
})

test('records a failure that the application reports', async () => {
  spans.length = 0
  await tracing.tracer.span('tool', 'search_chunks', 'q', async output => output({ error: 'x' }, 'The tool failed'))
  await flush()
  expect(spans[0]!.attributes['langfuse.observation.level']).toBe('ERROR')
  expect(spans[0]!.attributes['langfuse.observation.status_message']).toBe('The tool failed')
})

// The report agent must not read its own calls as new traces.
test('does not record the calls of an untraced client', async () => {
  const llm = untraced(createLlmClient({ baseUrl, apiKey: 'k', ingestModel: 'i', searchModel: 's' }))
  const params = { model: 'stand-in', max_tokens: 5, messages: [{ role: 'user' as const, content: 'hidden' }] }
  spans.length = 0
  await llm.create(params)
  await llm.stream(params, () => {})
  await flush()
  expect(spans).toEqual([])
})
