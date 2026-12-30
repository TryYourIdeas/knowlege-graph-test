import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createOriginalStore } from '#core/infrastructure/originals'

let root: string
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'kg-originals-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

describe('original store', () => {
  test('save then read gives the same bytes', async () => {
    const store = createOriginalStore(root)
    await store.save('/a/x.pdf', Buffer.from([0, 1, 255]))
    expect(await store.read('/a/x.pdf')).toEqual(Buffer.from([0, 1, 255]))
    expect(await store.has('/a/x.pdf')).toBe(true)
    expect(await store.has('/a/y.pdf')).toBe(false)
  })
  test('the copy name has 64 hex characters', async () => {
    await createOriginalStore(root).save('/a/private name.md', Buffer.from('x'))
    expect(await readdir(root)).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)])
  })
  test('save makes the folder', async () => {
    const store = createOriginalStore(join(root, 'data', 'originals'))
    await store.save('/a/x.md', Buffer.from('x'))
    expect(await store.has('/a/x.md')).toBe(true)
  })
  test('remove deletes the copy, and an absent copy does not fail', async () => {
    const store = createOriginalStore(root)
    await store.save('/a/x.md', Buffer.from('x'))
    await store.remove(['/a/x.md', '/a/never.md'])
    expect(await readdir(root)).toEqual([])
  })
})
