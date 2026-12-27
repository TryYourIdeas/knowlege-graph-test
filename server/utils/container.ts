import { extractGraph } from '../domain/extraction'
import { createIngestionService } from '../domain/ingestion'
import { loadConfig } from '../infrastructure/config'
import { createFileSource } from '../infrastructure/files'
import { createLlmClient } from '../infrastructure/llm'
import { createNeo4jGraph } from '../infrastructure/neo4jGraph'

async function create() {
  const config = loadConfig(process.env)
  const graph = createNeo4jGraph(config.neo4j)
  try {
    await graph.init()
  } catch (error) {
    await graph.close()
    throw error
  }
  const llm = createLlmClient(config.llm)
  const ingestion = createIngestionService({
    graph,
    files: createFileSource(),
    extract: text => extractGraph(llm, config.llm.ingestModel, text),
    now: () => new Date().toISOString(),
  })
  return { config, graph, llm, ingestion }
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
