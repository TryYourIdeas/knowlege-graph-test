import { expect, test, vi } from 'vitest'
import { useFiles } from '../../apps/importer/app/composables/useFiles'
import './setup'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

test('polls while a job runs and then stops', async () => {
  vi.useFakeTimers()
  const states = [{ running: true, total: 1, done: 0, revision: 0, failed: [] }, { running: false, total: 1, done: 1, revision: 0, failed: [] }]
  const fetch = vi.fn(async (url: string) => (url === '/api/files' ? json([]) : json(states.shift() ?? { running: false, total: 0, done: 0, revision: 0, failed: [] })))
  vi.stubGlobal('fetch', fetch)
  const { job, refresh } = useFiles()
  await refresh()
  expect(job.value.running).toBe(true)
  await vi.advanceTimersByTimeAsync(1000)
  expect(job.value.running).toBe(false)
  const calls = fetch.mock.calls.length
  await vi.advanceTimersByTimeAsync(5000)
  expect(fetch).toHaveBeenCalledTimes(calls)
})

test('keeps the server message when the folder is refused', async () => {
  vi.stubGlobal('fetch', async () => json({ message: 'Directory not found: /x' }, 400))
  const { addDirectory, error } = useFiles()
  await addDirectory('/x')
  expect(error.value).toBe('Directory not found: /x')
})
