import { describe, expect, test } from 'vitest'
import { isAllowed } from '#core/server/utils/isAllowed'

describe('isAllowed', () => {
  test.each(['localhost:3000', '127.0.0.1:3000', '[::1]:3000', 'localhost'])('accepts a GET for %s', (host) => {
    expect(isAllowed('GET', { host })).toBe(true)
  })
  test.each(['evil.example', 'localhost.evil.example:3000', '192.168.1.5:3000', ''])('rejects the host %j', (host) => {
    expect(isAllowed('GET', { host })).toBe(false)
  })
  test('accepts a JSON POST', () => {
    expect(isAllowed('POST', { host: 'localhost', 'content-type': 'application/json; charset=utf-8' })).toBe(true)
  })
  test.each([undefined, 'text/plain', 'application/x-www-form-urlencoded'])('rejects a POST with content type %s', (type) => {
    expect(isAllowed('POST', { host: 'localhost', 'content-type': type })).toBe(false)
  })
})
