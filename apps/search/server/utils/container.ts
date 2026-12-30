import { extractGraph } from '../domain/extraction'
import { createIngestionService } from '../domain/ingestion'
import { summarizeDocument } from '../domain/summary'
import { loadConfig } from '#core/infrastructure/config'
import { createFileSource } from '../infrastructure/files'
import { createLlmClient } from '#core/infrastructure/llm'
import { createNeo4jGraph } from '#core/infrastructure/neo4jGraph'
import { startTracing } from '#core/infrastructure/tracing'

let tracing: ReturnType<typeof startTracing> | undefined
let stopIngestion: (() => Promise<void>) | undefined

/** Call before a normal stop of the server. */
export async function closeContainer() {
  await stopIngestion?.().catch(error => console.error(error))
  await flushTracing()
}

/** Sends the traces that are not sent yet. */
async function flushTracing() {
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
  const files = createFileSource()
  const ingestion = createIngestionService({
    graph,
    files,
    extract: text => extractGraph(llm, config.llm.ingestModel, text),
    summarize: (text, topics) => summarizeDocument(llm, config.llm.ingestModel, text, topics),
    now: () => new Date().toISOString(),
    tracer,
  })
  // The queue of the last run continues, and files without a title get one.
  await ingestion.resume().catch(error => console.error(error))
  stopIngestion = () => ingestion.stop()
  return { config, graph, files, llm, ingestion, tracer }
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
