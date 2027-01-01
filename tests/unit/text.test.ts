import { expect, test } from 'vitest'
import { normalizeName } from '#core/domain/text'

test('normalizeName ignores case and extra spaces', () => {
  expect(normalizeName('  Ada   LOVELACE ')).toBe('ada lovelace')
})
