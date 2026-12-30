import { describe, expect, test } from 'vitest'
import { extractGraph, NoGraphError } from '../../apps/search/server/domain/extraction'
import { fakeLlm, reply, textBlock, toolUse } from './fakes'

const ada = { name: 'Ada', type: 'Person', description: 'A mathematician' }
const engine = { name: 'Analytical Engine', type: 'Technology', description: 'A machine' }
const wrote = { source: 'ada', target: 'Analytical Engine', type: 'wrote about', description: 'Notes' }
const good = { entities: [ada, engine], relationships: [wrote] }

describe('extractGraph', () => {
  test('returns the input of the record_graph call', async () => {
    const { llm, requests } = fakeLlm([reply([toolUse('record_graph', good)])])
    expect(await extractGraph(llm, 'm', 'text')).toEqual(good)
    expect(requests[0]!.tool_choice).toEqual({ type: 'auto' })
    expect(requests[0]!.model).toBe('m')
  })
  test('drops a relationship with an unknown endpoint', async () => {
    const input = { entities: [ada], relationships: [wrote] }
    const { llm } = fakeLlm([reply([toolUse('record_graph', input)])])
    expect((await extractGraph(llm, 'm', 'text')).relationships).toEqual([])
  })
  test('maps an unknown entity type to Other', async () => {
    const input = { entities: [{ ...ada, type: 'Mathematician' }], relationships: [] }
    const { llm } = fakeLlm([reply([toolUse('record_graph', input)])])
    expect((await extractGraph(llm, 'm', 'text')).entities[0]!.type).toBe('Other')
  })
  test('accepts missing lists and descriptions, and cuts long text', async () => {
    const input = { entities: [{ name: 'Ada', type: 'Person' }, { ...engine, description: 'x'.repeat(2000) }] }
    const { llm, requests } = fakeLlm([reply([toolUse('record_graph', input)])])
    const result = await extractGraph(llm, 'm', 'text')
    expect(result.entities.map(e => e.description.length)).toEqual([0, 1000])
    expect(result.relationships).toEqual([])
    expect(requests).toHaveLength(1)
  })
  test('tries a second time after invalid data', async () => {
    const { llm, requests } = fakeLlm([
      reply([toolUse('record_graph', { entities: 'no' })]),
      reply([toolUse('record_graph', good)]),
    ])
    expect(await extractGraph(llm, 'm', 'text')).toEqual(good)
    expect(requests).toHaveLength(2)
  })
  test('fails after two replies without a tool call', async () => {
    const { llm } = fakeLlm([reply([textBlock('no')], 'end_turn'), reply([textBlock('no')], 'end_turn')])
    await expect(extractGraph(llm, 'm', 'text')).rejects.toThrow(NoGraphError)
  })
  test.each(['max_tokens', 'refusal'] as const)('fails on stop reason %s', async (stop) => {
    const { llm, requests } = fakeLlm([reply([toolUse('record_graph', good)], stop)])
    await expect(extractGraph(llm, 'm', 'text')).rejects.toThrow(stop)
    expect(requests).toHaveLength(1)
  })
})
