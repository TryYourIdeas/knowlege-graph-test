import { defineConfig } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// These values replace the values in .env, so the test cannot touch the user's data.
const env = {
  HOST: '127.0.0.1',
  LLM_BASE_URL: 'http://127.0.0.1:7160', LLM_API_KEY: 'test',
  LLM_INGEST_MODEL: 'fake', LLM_SEARCH_MODEL: 'fake',
  NEO4J_URI: 'bolt://localhost:7476', NEO4J_USER: 'neo4j', NEO4J_PASSWORD: 'test-password',
  // No traces from the test.
  LANGFUSE_BASE_URL: '', LANGFUSE_PUBLIC_KEY: '', LANGFUSE_SECRET_KEY: '',
  ORIGINALS_DIR: join(tmpdir(), 'kg-e2e-originals'),
  IMPORT_PAUSE_SECONDS: '0',
}

const app = (name: string, port: number) => ({
  command: `npx nuxt build apps/${name} && node apps/${name}/.output/server/index.mjs`,
  url: `http://127.0.0.1:${port}`,
  reuseExistingServer: false,
  timeout: 180_000,
  env: { ...env, PORT: String(port) },
})

// Needs the test database: docker compose --profile test up -d --wait neo4j-test
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.spec.ts',
  timeout: 90_000,
  webServer: [
    { command: 'node tests/e2e/fakeLlm.ts', url: 'http://127.0.0.1:7160', reuseExistingServer: false },
    app('importer', 7151),
    app('search', 7150),
  ],
})
