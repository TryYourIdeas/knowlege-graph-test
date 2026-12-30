import { createHash } from 'node:crypto'
import type { Chunk } from './ports'

export function chunkId(path: string, position: number): string {
  return `${createHash('sha1').update(path).digest('hex').slice(0, 12)}-${position}`
}

/** Divides each page into overlapping chunks. It prefers to cut at white space. */
export function chunkPages(path: string, pages: { text: string; page?: number }[], size = 2000, overlap = 200): Chunk[] {
  const chunks: Chunk[] = []
  for (const { text, page } of pages) {
    const clean = text.trim()
    let start = 0
    while (start < clean.length) {
      let end = Math.min(start + size, clean.length)
      if (end < clean.length) {
        const space = clean.slice(start, end).search(/\s\S*$/)
        if (space > size / 2) end = start + space
      }
      const position = chunks.length
      chunks.push({ id: chunkId(path, position), position, page, text: clean.slice(start, end).trim() })
      if (end === clean.length) break
      start = end - overlap
    }
  }
  return chunks
}

export function normalizeName(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}
