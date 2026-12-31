import { describe, expect, test } from 'vitest'
import { loadConfig } from '#core/infrastructure/config'

const full = {
  LLM_BASE_URL: 'http://h:1', LLM_API_KEY: 'k', LLM_INGEST_MODEL: 'i', LLM_SEARCH_MODEL: 's',
  NEO4J_URI: 'bolt://n', NEO4J_USER: 'u', NEO4J_PASSWORD: 'p',
}

describe('loadConfig', () => {
  test('groups the settings', () => {
    expect(loadConfig(full)).toEqual({
      llm: { baseUrl: 'http://h:1', apiKey: 'k', ingestModel: 'i', searchModel: 's' },
      neo4j: { uri: 'bolt://n', user: 'u', password: 'p' },
      originalsDir: 'data/originals',
      importPauseSeconds: 60,
    })
    expect(loadConfig({ ...full, ORIGINALS_DIR: '/data/originals' }).originalsDir).toBe('/data/originals')
  })
  const keys = { LANGFUSE_BASE_URL: 'http://l:1', LANGFUSE_PUBLIC_KEY: 'pk', LANGFUSE_SECRET_KEY: 'sk' }
  test('turns tracing on only with all three Langfuse variables', () => {
    expect(loadConfig({ ...full, ...keys }).langfuse).toEqual({ baseUrl: 'http://l:1', publicKey: 'pk', secretKey: 'sk' })
    for (const name of Object.keys(keys)) expect(loadConfig({ ...full, ...keys, [name]: ' ' }).langfuse).toBeUndefined()
  })
  test('names all missing variables', () => {
    expect(() => loadConfig({ LLM_API_KEY: 'k' }))
      .toThrow(/LLM_BASE_URL.*LLM_INGEST_MODEL.*LLM_SEARCH_MODEL.*NEO4J_URI.*NEO4J_USER.*NEO4J_PASSWORD/s)
  })
  test('removes a trailing slash and /v1 from the base URL', () => {
    expect(loadConfig({ ...full, LLM_BASE_URL: 'http://h:1/v1/' }).llm.baseUrl).toBe('http://h:1')
  })
})

describe('failure reports', () => {
  const langfuse = { LANGFUSE_BASE_URL: 'http://l:1', LANGFUSE_PUBLIC_KEY: 'pk', LANGFUSE_SECRET_KEY: 'sk' }
  test.each([
    [{}, { minutes: 60, dir: 'docs/feedback/failures' }],
    [{ FAILURE_REPORT_MINUTES: '5', FAILURE_REPORT_DIR: '/tmp/r' }, { minutes: 5, dir: '/tmp/r' }],
    [{ FAILURE_REPORT_MINUTES: '0' }, undefined],
  ])('reads %j', (env, reports) => {
    expect(loadConfig({ ...full, ...langfuse, ...env }).reports).toEqual(reports)
  })
  test('are off without Langfuse', () => {
    expect(loadConfig(full).reports).toBeUndefined()
  })
  test('rejects an interval that is not a number', () => {
    expect(() => loadConfig({ ...full, ...langfuse, FAILURE_REPORT_MINUTES: 'x' })).toThrow('FAILURE_REPORT_MINUTES')
  })
})

describe('pause between two imports', () => {
  test.each([['0', 0], ['90', 90], [' ', 60]])('reads %j', (value, seconds) => {
    expect(loadConfig({ ...full, IMPORT_PAUSE_SECONDS: value }).importPauseSeconds).toBe(seconds)
  })
  test.each(['x', '-1'])('rejects %j', (value) => {
    expect(() => loadConfig({ ...full, IMPORT_PAUSE_SECONDS: value })).toThrow('IMPORT_PAUSE_SECONDS')
  })
})
