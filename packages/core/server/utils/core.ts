import { loadConfig } from '../../infrastructure/config'
import { createLlmClient } from '../../infrastructure/llm'
import { createNeo4jGraph } from '../../infrastructure/neo4jGraph'
import { createOriginalStore } from '../../infrastructure/originals'
import { startTracing } from '../../infrastructure/tracing'

/** The parts that the container of each application has. */
let tracing: ReturnType<typeof startTracing> | undefined

export async function openCore() {
  const config = loadConfig(process.env)
  const graph = createNeo4jGraph(config.neo4j)
  try {
    await graph.init()
  } catch (error) {
    await graph.close()
    throw error
  }
  if (config.langfuse) tracing ??= startTracing(config.langfuse)
  return { config, graph, llm: createLlmClient(config.llm), originals: createOriginalStore(config.originalsDir), tracer: tracing?.tracer }
}

/** Sends the traces that are not sent yet. */
export async function flushTracing() {
  await tracing?.shutdown().catch(error => console.error(error))
}

/** Connects the adapters to the domain at first use. After a failure, the next call tries again. */
export function lazyContainer<T>(create: () => Promise<T>): () => Promise<T> {
  let container: Promise<T> | undefined
  return () => {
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
}

/** Connects at the start of the server, without a request. After a failure, it tries again. */
export function connectAtStart(use: () => Promise<unknown>) {
  const connect = () => use().catch(() => { setTimeout(connect, 60_000).unref() })
  connect()
}
