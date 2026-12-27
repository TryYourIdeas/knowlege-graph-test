import { describe, expect, test } from 'vitest'
import { loadConfig } from '../../server/infrastructure/config'

const full = {
  LLM_BASE_URL: 'http://h:1', LLM_API_KEY: 'k', LLM_INGEST_MODEL: 'i', LLM_SEARCH_MODEL: 's',
  NEO4J_URI: 'bolt://n', NEO4J_USER: 'u', NEO4J_PASSWORD: 'p',
}

describe('loadConfig', () => {
  test('groups the settings', () => {
    expect(loadConfig(full)).toEqual({
      llm: { baseUrl: 'http://h:1', apiKey: 'k', ingestModel: 'i', searchModel: 's' },
      neo4j: { uri: 'bolt://n', user: 'u', password: 'p' },
    })
  })
  test('names all missing variables', () => {
    expect(() => loadConfig({ LLM_API_KEY: 'k' }))
      .toThrow(/LLM_BASE_URL.*LLM_INGEST_MODEL.*LLM_SEARCH_MODEL.*NEO4J_URI.*NEO4J_USER.*NEO4J_PASSWORD/s)
  })
  test('removes a trailing slash and /v1 from the base URL', () => {
    expect(loadConfig({ ...full, LLM_BASE_URL: 'http://h:1/v1/' }).llm.baseUrl).toBe('http://h:1')
  })
})
