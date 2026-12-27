import { defineConfig } from '@playwright/test'

// Needs the test database: docker compose --profile test up -d --wait neo4j-test
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.spec.ts',
  use: { baseURL: 'http://127.0.0.1:3199' },
  webServer: [
    { command: 'node tests/e2e/fakeLlm.ts', url: 'http://127.0.0.1:4010', reuseExistingServer: false },
    {
      command: 'npm run build && node .output/server/index.mjs',
      url: 'http://127.0.0.1:3199',
      reuseExistingServer: false,
      timeout: 180_000,
      // These values replace the values in .env, so the test cannot touch the user's data.
      env: {
        HOST: '127.0.0.1', PORT: '3199',
        LLM_BASE_URL: 'http://127.0.0.1:4010', LLM_API_KEY: 'test',
        LLM_INGEST_MODEL: 'fake', LLM_SEARCH_MODEL: 'fake',
        NEO4J_URI: 'bolt://localhost:7688', NEO4J_USER: 'neo4j', NEO4J_PASSWORD: 'test-password',
      },
    },
  ],
})
