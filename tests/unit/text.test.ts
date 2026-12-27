import { describe, expect, test } from 'vitest'
import { chunkId, chunkPages, normalizeName } from '../../server/domain/text'

describe('chunkPages', () => {
  test('gives 3 chunks for 5000 characters, none longer than the size', () => {
    const chunks = chunkPages('/a.txt', [{ text: 'word '.repeat(1000) }])
    expect(chunks).toHaveLength(3)
    expect(chunks.every(c => c.text.length <= 2000)).toBe(true)
  })
  test('keeps page numbers and counts positions over all pages', () => {
    const chunks = chunkPages('/a.pdf', [{ text: 'one', page: 1 }, { text: 'two', page: 2 }])
    expect(chunks.map(c => [c.position, c.page, c.text])).toEqual([[0, 1, 'one'], [1, 2, 'two']])
    expect(chunks[1]!.id).toBe(chunkId('/a.pdf', 1))
  })
  test('gives no chunks for empty pages', () => {
    expect(chunkPages('/a.pdf', [{ text: '  \n ', page: 1 }])).toEqual([])
  })
  test('ends when a long text has no spaces', () => {
    const chunks = chunkPages('/a.txt', [{ text: 'x'.repeat(4100) }])
    expect(chunks.map(c => c.text.length)).toEqual([2000, 2000, 500])
  })
})

test('chunkId is 12 hex characters and the position', () => {
  expect(chunkId('/a.txt', 3)).toMatch(/^[0-9a-f]{12}-3$/)
  expect(chunkId('/a.txt', 3)).toBe(chunkId('/a.txt', 3))
})

test('normalizeName ignores case and extra spaces', () => {
  expect(normalizeName('  Ada   LOVELACE ')).toBe('ada lovelace')
})
