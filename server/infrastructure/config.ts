export interface Config {
  llm: { baseUrl: string; apiKey: string; ingestModel: string; searchModel: string }
  neo4j: { uri: string; user: string; password: string }
  /** Without it, tracing is off. */
  langfuse?: { baseUrl: string; publicKey: string; secretKey: string }
}

const REQUIRED = [
  'LLM_BASE_URL', 'LLM_API_KEY', 'LLM_INGEST_MODEL', 'LLM_SEARCH_MODEL',
  'NEO4J_URI', 'NEO4J_USER', 'NEO4J_PASSWORD',
] as const

export function loadConfig(env: Record<string, string | undefined>): Config {
  const missing = REQUIRED.filter(name => !env[name]?.trim())
  if (missing.length) throw new Error(`Set these variables in .env: ${missing.join(', ')}`)
  const value = (name: typeof REQUIRED[number]) => env[name]!.trim()
  const [baseUrl, publicKey, secretKey] = ['LANGFUSE_BASE_URL', 'LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY'].map(name => env[name]?.trim())
  return {
    ...(baseUrl && publicKey && secretKey && { langfuse: { baseUrl, publicKey, secretKey } }),
    llm: {
      // The SDK adds /v1 itself.
      baseUrl: value('LLM_BASE_URL').replace(/\/+$/, '').replace(/\/v1$/, ''),
      apiKey: value('LLM_API_KEY'),
      ingestModel: value('LLM_INGEST_MODEL'),
      searchModel: value('LLM_SEARCH_MODEL'),
    },
    neo4j: { uri: value('NEO4J_URI'), user: value('NEO4J_USER'), password: value('NEO4J_PASSWORD') },
  }
}
