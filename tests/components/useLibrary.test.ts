import { expect, test, vi } from 'vitest'
import { useLibrary } from '../../apps/search/app/composables/useLibrary'
import './setup'

const file = (path: string, addedAt = 'then') => ({ path, directory: '/d', status: 'indexed', addedAt, topics: [] })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function setup(...lists: unknown[][]) {
  let current = lists[0]!
  const fetch = vi.fn(async () => json(current))
  vi.stubGlobal('fetch', fetch)
  const next = () => { current = lists.splice(1, 1)[0] ?? current }
  return { fetch, next, ...useLibrary() }
}

test('reads at the start, after 10 seconds and on focus, until it stops', async () => {
  vi.useFakeTimers()
  const { fetch, start } = setup([])
  const stop = start()
  await vi.advanceTimersByTimeAsync(0)
  expect(fetch).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(fetch).toHaveBeenCalledTimes(2)
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(0)
  expect(fetch).toHaveBeenCalledTimes(3)
  stop()
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(30_000)
  expect(fetch).toHaveBeenCalledTimes(3)
})

test.each([
  ['a file leaves the list', [file('/a'), file('/b')], [file('/a')], 1],
  ['a file has a new addedAt', [file('/a')], [file('/a', 'later')], 1],
  ['a file is added', [file('/a')], [file('/a'), file('/b')], 0],
])('when %s, resetKey is correct', async (_name, before, after, expected) => {
  const { refresh, next, resetKey, files } = setup(before, after)
  await refresh()
  expect(resetKey.value).toBe(0)
  next()
  await refresh()
  expect(files.value).toEqual(after)
  expect(resetKey.value).toBe(expected)
})

test('a failed read keeps the files and resetKey, and sets the error', async () => {
  const { refresh, files, resetKey, error } = setup([file('/a')])
  await refresh()
  vi.stubGlobal('fetch', async () => json({ message: 'Cannot connect to Neo4j.' }, 503))
  await refresh()
  expect(files.value).toEqual([file('/a')])
  expect(resetKey.value).toBe(0)
  expect(error.value).toBe('Cannot connect to Neo4j.')
  vi.stubGlobal('fetch', async () => json([file('/a')]))
  await refresh()
  expect(error.value).toBe('')
})
