import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { createLangfuseFailures } from '../../apps/search/server/infrastructure/langfuseFailures'

let requests: { url: URL; authorization?: string }[] = []
let pages: unknown[] = []
let status = 200
const server = createServer((req, res) => {
  requests.push({ url: new URL(req.url!, 'http://x'), authorization: req.headers.authorization })
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(pages.shift() ?? { data: [], meta: {} }))
})
let source: ReturnType<typeof createLangfuseFailures>

beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  source = createLangfuseFailures({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, publicKey: 'pk', secretKey: 'sk' })
})
afterAll(() => { server.close() })

const row = (id: string, endTime: string, extra = {}) =>
  ({ traceId: id, name: 'chat', startTime: '2026-12-27T01:00:00.000Z', endTime, statusMessage: 'boom', level: 'ERROR', ...extra })

test('reads all pages of the errors that ended in the period', async () => {
  requests = []
  status = 200
  pages = [
    // A long span can start before the period and end in it.
    { data: [row('late', '2026-12-27T11:30:00.000Z'), row('old', '2026-12-27T09:00:00.000Z')], meta: { cursor: 'next' } },
    { data: [row('edge', '2026-12-27T11:00:00.000Z'), row('mid', '2026-12-27T11:10:00.000Z', { statusMessage: null })], meta: {} },
  ]
  const found = await source.failures(new Date('2026-12-27T11:00:00.000Z'), new Date('2026-12-27T12:00:00.000Z'))
  expect(found).toEqual([
    { time: '2026-12-27T11:10:00.000Z', name: 'chat', reason: 'No reason in the trace', traceId: 'mid' },
    { time: '2026-12-27T11:30:00.000Z', name: 'chat', reason: 'boom', traceId: 'late' },
  ])
  expect(requests[0]!.url.pathname).toBe('/api/public/v2/observations')
  expect(Object.fromEntries(requests[0]!.url.searchParams)).toMatchObject({
    level: 'ERROR', fromStartTime: '2026-12-26T11:00:00.000Z', toStartTime: '2026-12-27T12:00:00.000Z',
  })
  expect(requests[1]!.url.searchParams.get('cursor')).toBe('next')
  expect(requests[0]!.authorization).toBe(`Basic ${Buffer.from('pk:sk').toString('base64')}`)
})

test('reads one trace in the order of its steps', async () => {
  requests = []
  pages = [{ data: [
    { name: 'tool', startTime: '2', input: 'i2', output: 'o2', level: 'ERROR', statusMessage: 'boom' },
    { name: 'chat', startTime: '1', input: 'i1', output: null, level: 'DEFAULT', statusMessage: null },
  ], meta: {} }]
  expect(await source.trace('abc')).toEqual([{ name: 'chat', input: 'i1' }, { name: 'tool', input: 'i2', output: 'o2', error: 'boom' }])
  expect(requests[0]!.url.searchParams.get('traceId')).toBe('abc')
})

test('rejects when Langfuse gives an error', async () => {
  status = 401
  await expect(source.trace('abc')).rejects.toThrow('401')
})
