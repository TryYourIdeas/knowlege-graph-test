import { cleanup } from '@testing-library/vue'
import axe from 'axe-core'
import { afterEach, expect, vi } from 'vitest'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

export async function expectAccessible(element: Element) {
  // happy-dom does not compute colours.
  const { violations } = await axe.run(element, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
  expect(violations.map(v => v.id)).toEqual([])
}
