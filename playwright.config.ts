import { defineConfig } from '@playwright/test'

// Needs the test database: docker compose --profile test up -d --wait neo4j-test
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.spec.ts',
  use: { baseURL: 'http://127.0.0.1:7150' },
  webServer: [
    { command: 'node tests/e2e/fakeLlm.ts', url: 'http://127.0.0.1:7160', reuseExistingServer: false },
    {
      command: 'npm run build && node apps/search/.output/server/index.mjs',
      url: 'http://127.0.0.1:7150',
      reuseExistingServer: false,
      timeout: 180_000,
      // These values replace the values in .env, so the test cannot touch the user's data.
      env: {
        HOST: '127.0.0.1', PORT: '7150',
        LLM_BASE_URL: 'http://127.0.0.1:7160', LLM_API_KEY: 'test',
        LLM_INGEST_MODEL: 'fake', LLM_SEARCH_MODEL: 'fake',
        NEO4J_URI: 'bolt://localhost:7476', NEO4J_USER: 'neo4j', NEO4J_PASSWORD: 'test-password',
        // No traces from the test.
        LANGFUSE_BASE_URL: '', LANGFUSE_PUBLIC_KEY: '', LANGFUSE_SECRET_KEY: '',
      },
    },
  ],
})
