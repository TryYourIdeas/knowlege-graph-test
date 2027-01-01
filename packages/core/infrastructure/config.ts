export interface Config {
  llm: { baseUrl: string; apiKey: string; ingestModel: string; searchModel: string }
  neo4j: { uri: string; user: string; password: string }
  /** Without it, tracing is off. */
  langfuse?: { baseUrl: string; publicKey: string; secretKey: string }
  /** The failure reports. They need Langfuse. */
  reports?: { minutes: number; dir: string }
  /** The folder of the file copies. */
  originalsDir: string
  /** The pause of the importer between two files. */
  importPauseSeconds: number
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
  const minutes = Number(env.FAILURE_REPORT_MINUTES?.trim() || 60)
  if (!(minutes >= 0)) throw new Error('FAILURE_REPORT_MINUTES must be a number of minutes, or 0')
  const pause = Number(env.IMPORT_PAUSE_SECONDS?.trim() || 60)
  if (!(pause >= 0)) throw new Error('IMPORT_PAUSE_SECONDS must be a number of seconds, or 0')
  const dir = env.FAILURE_REPORT_DIR?.trim() || 'docs/feedback/failures'
  return {
    originalsDir: env.ORIGINALS_DIR?.trim() || 'data/originals',
    importPauseSeconds: pause,
    ...(baseUrl && publicKey && secretKey && minutes && { reports: { minutes, dir } }),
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
