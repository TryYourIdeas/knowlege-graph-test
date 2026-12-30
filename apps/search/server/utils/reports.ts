import { createFailureReporter } from '../../domain/failureReport'
import { loadConfig } from '#core/infrastructure/config'
import { createLangfuseFailures } from '../../infrastructure/langfuseFailures'
import { createLlmClient } from '#core/infrastructure/llm'
import { createReportStore } from '../../infrastructure/reportStore'
import { repeatEvery } from '../../infrastructure/schedule'
import { untraced } from '#core/infrastructure/tracing'

/** Starts the hourly failure report. It does not need Neo4j. Returns a stop function. */
export function startFailureReports() {
  try {
    const config = loadConfig(process.env)
    if (!config.langfuse || !config.reports) return () => {}
    const run = createFailureReporter({
      source: createLangfuseFailures(config.langfuse),
      store: createReportStore(config.reports.dir),
      llm: untraced(createLlmClient(config.llm)),
      model: config.llm.searchModel,
      now: () => new Date(),
    })
    return repeatEvery(config.reports.minutes * 60_000, () => run().catch((error: Error) => {
      throw new Error(`Failure report: ${error.message}`)
    }))
  } catch (error) {
    console.error((error as Error).message)
    return () => {}
  }
}
