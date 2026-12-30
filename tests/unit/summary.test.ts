import { describe, expect, test } from 'vitest'
import { summarizeDocument } from '../../apps/search/server/domain/summary'
import { fakeLlm, reply, textBlock, toolUse } from './fakes'

const record = (input: unknown) => reply([toolUse('record_summary', input)])

describe('summarizeDocument', () => {
  test('gives the model the text and the current topics', async () => {
    const { llm, requests } = fakeLlm([record({ title: 'Ada', topics: ['History'] })])
    expect(await summarizeDocument(llm, 'm', 'Ada wrote notes', ['History', 'Computing'])).toEqual({ title: 'Ada', topics: ['History'] })
    expect(requests[0]!.messages[0]!.content).toMatch(/History, Computing[\s\S]*Ada wrote notes/)
  })

  // The page shows topics with commas, so a topic cannot contain one.
  test('keeps at most 5 topics without commas or copies', async () => {
    const { llm } = fakeLlm([record({ title: ' Ada ', topics: ['A, B', 'a b', ' ', 'c', 'd', 'e', 'f', 'g'] })])
    expect(await summarizeDocument(llm, 'm', 'x', [])).toEqual({ title: 'Ada', topics: ['A B', 'c', 'd', 'e', 'f'] })
  })

  test('tries one more time, then fails', async () => {
    const { llm, requests } = fakeLlm([reply([textBlock('no')], 'end_turn'), record({ title: '' })])
    await expect(summarizeDocument(llm, 'm', 'x', [])).rejects.toThrow('The model returned no title')
    expect(requests).toHaveLength(2)
  })
})
