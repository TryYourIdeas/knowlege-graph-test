import { describe, expect, test } from 'vitest'
import { openDocument } from '#core/domain/view'
import type { GraphRepository, OriginalStore } from '#core/domain/ports'

const graph = { listFiles: async () => [{ path: '/d/a.pdf' }, { path: '/d/b.md' }] } as unknown as GraphRepository
const read: string[] = []
const originals = { read: async (path: string) => { read.push(path); return Buffer.from('x') } } as unknown as OriginalStore

describe('openDocument', () => {
  test.each([
    ['/d/a.pdf', 'application/pdf', 'a.pdf'],
    ['/d/b.md', 'text/plain; charset=utf-8', 'b.md'],
  ])('gives %s as %s', async (path, contentType, name) => {
    expect(await openDocument(graph, originals, path)).toEqual({ bytes: Buffer.from('x'), contentType, name })
  })

  test.each(['/etc/passwd', '/d/../etc/passwd', ''])('does not read %j, which is not in the index', async (path) => {
    read.length = 0
    expect(await openDocument(graph, originals, path)).toBeUndefined()
    expect(read).toEqual([])
  })
})
