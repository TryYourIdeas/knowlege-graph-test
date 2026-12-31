import { flushTracing, lazyContainer, openCore } from '#core/server/utils/core'
import { extractGraph } from '../../domain/extraction'
import { createIngestionService } from '../../domain/ingestion'
import { summarizeDocument } from '../../domain/summary'
import { createFileSource } from '../../infrastructure/files'

let stopIngestion: (() => Promise<void>) | undefined

/** Call before a normal stop of the server. */
export async function closeContainer() {
  await stopIngestion?.().catch(error => console.error(error))
  await flushTracing()
}

export const useContainer = lazyContainer(async () => {
  const { config, graph, llm, originals, tracer } = await openCore()
  const files = createFileSource()
  const ingestion = createIngestionService({
    graph,
    files,
    originals,
    extract: text => extractGraph(llm, config.llm.ingestModel, text),
    summarize: (text, topics) => summarizeDocument(llm, config.llm.ingestModel, text, topics),
    now: () => new Date().toISOString(),
    pauseMs: config.importPauseSeconds * 1000,
    tracer,
  })
  // The queue of the last run continues, and files without a title get one.
  await ingestion.resume().catch(error => console.error(error))
  // Files that were imported before the copies existed get one.
  void ingestion.backfill().catch(error => console.error(error))
  stopIngestion = () => ingestion.stop()
  return { config, graph, originals, ingestion, tracer }
})
