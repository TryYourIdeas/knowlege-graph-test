import { extractGraph } from '../domain/extraction'
import { createIngestionService } from '../domain/ingestion'
import { loadConfig } from '../infrastructure/config'
import { createFileSource } from '../infrastructure/files'
import { createLlmClient } from '../infrastructure/llm'
import { createNeo4jGraph } from '../infrastructure/neo4jGraph'
import { startTracing } from '../infrastructure/tracing'

let tracing: ReturnType<typeof startTracing> | undefined

/** Sends the traces that are not sent yet. */
export async function flushTracing() {
  await tracing?.shutdown().catch(error => console.error(error))
}

async function create() {
  const config = loadConfig(process.env)
  const graph = createNeo4jGraph(config.neo4j)
  try {
    await graph.init()
  } catch (error) {
    await graph.close()
    throw error
  }
  if (config.langfuse) tracing ??= startTracing(config.langfuse)
  const tracer = tracing?.tracer
  const llm = createLlmClient(config.llm)
  const ingestion = createIngestionService({
    graph,
    files: createFileSource(),
    extract: text => extractGraph(llm, config.llm.ingestModel, text),
    now: () => new Date().toISOString(),
    tracer,
  })
  return { config, graph, llm, ingestion, tracer }
}

let container: ReturnType<typeof create> | undefined

/** Connects the adapters to the domain at first use. After a failure, the next request tries again. */
export function useContainer() {
  container ??= create().catch((error) => {
    container = undefined
    console.error(error)
    const reason = error instanceof Error && error.message.startsWith('Set these variables')
      ? error.message
      : 'Cannot connect to Neo4j. Make sure that the container runs and that .env is correct.'
    throw createError({ statusCode: 503, message: reason })
  })
  return container
}
