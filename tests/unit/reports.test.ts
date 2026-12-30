import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { createReportStore } from '../../apps/search/server/infrastructure/reportStore'
import { repeatEvery } from '../../apps/search/server/infrastructure/schedule'

afterEach(() => { vi.useRealTimers() })

test('keeps the reports and the time of the last run in the directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'reports-'))
  const store = createReportStore(join(root, 'a/failures'))
  expect(await store.lastRun()).toBeUndefined()
  await store.setLastRun('2026-12-27T11:58:00.000Z')
  await store.write('r.md', '# R\n')
  expect(await store.lastRun()).toBe('2026-12-27T11:58:00.000Z')
  expect(await readFile(join(root, 'a/failures/r.md'), 'utf8')).toBe('# R\n')
  await rm(root, { recursive: true })
})

test('runs at once and then after each interval, also after an error', async () => {
  vi.useFakeTimers()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const work = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(undefined)
  const stop = repeatEvery(1000, work)
  expect(work).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(2000)
  expect(work).toHaveBeenCalledTimes(3)
  expect(log).toHaveBeenCalledWith('down')
  stop()
  await vi.advanceTimersByTimeAsync(2000)
  expect(work).toHaveBeenCalledTimes(3)
  log.mockRestore()
})
