import { expect, test } from 'vitest'
import { ground } from '../../apps/search/server/domain/grounding'

test('numbers citations in order of first use and removes unknown ids', () => {
  expect(ground('A [c:x-0] B [c:bad-1] C [c:x-0]', new Set(['x-0'])))
    .toEqual({ answer: 'A [1] B  C [1]', chunkIds: ['x-0'] })
})
test('reads a marker with more than one id', () => {
  expect(ground('A [c:x-0, c:y-1].', new Set(['x-0', 'y-1'])))
    .toEqual({ answer: 'A [1][2].', chunkIds: ['x-0', 'y-1'] })
})
test('removes numbers that the model wrote itself', () => {
  expect(ground('A [1] B [c:x-0]', new Set(['x-0'])).answer).toBe('A  B [1]')
})

test('keeps bracketed numbers that come from the documents', () => {
  expect(ground('Read argv[1] and note [12]. [c:x-0]', new Set(['x-0']), 'see note [12]').answer)
    .toBe('Read argv[1] and note [12]. [1]')
})
