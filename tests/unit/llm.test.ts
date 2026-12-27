import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { Unavailable } from '../../server/domain/ports'
import { createLlmClient } from '../../server/infrastructure/llm'

let server: Server
let seen: { url?: string; headers: IncomingHttpHeaders }

beforeAll(async () => {
  server = createServer((req, res) => {
    seen = { url: req.url, headers: req.headers }
    const status = Number(/status=(\d+)/.exec(req.url!)?.[1])
    if (status) return res.writeHead(status, { 'x-should-retry': 'false' }).end('{}')
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: 'end_turn', usage: {} }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
})
afterAll(() => { vi.unstubAllEnvs(); server.close() })

test('sends only the configured key to the configured endpoint', async () => {
  vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'other-token')
  vi.stubEnv('ANTHROPIC_API_KEY', 'other-key')
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const llm = createLlmClient({ baseUrl, apiKey: 'configured', ingestModel: 'i', searchModel: 's' })
  await llm.create({ model: 'x', max_tokens: 5, messages: [{ role: 'user', content: 'hi' }] })
  expect(seen.url).toBe('/v1/messages')
  expect(seen.headers.authorization).toBe('Bearer configured')
  expect(JSON.stringify(seen.headers)).not.toMatch(/other-(token|key)/)
})

// An endpoint that does not respond must not make a file fail. An error for one request must.
test.each([
  ['no server', 'http://127.0.0.1:1', true],
  ['503', 'status=503', true],
  ['429', 'status=429', true],
  ['500', 'status=500', false],
  ['400', 'status=400', false],
])('reports %s as unavailable: %s -> %s', async (_name, target, unavailable) => {
  const baseUrl = target.startsWith('http') ? target : `http://127.0.0.1:${(server.address() as AddressInfo).port}/${target}`
  const llm = createLlmClient({ baseUrl, apiKey: 'k', ingestModel: 'i', searchModel: 's' })
  const error = await llm.create({ model: 'x', max_tokens: 5, messages: [{ role: 'user', content: 'hi' }] }).catch(e => e)
  expect(error).toBeInstanceOf(Error)
  expect(error instanceof Unavailable).toBe(unavailable)
}, 30_000)
