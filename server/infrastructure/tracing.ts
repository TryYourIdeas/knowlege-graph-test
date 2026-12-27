import Anthropic from '@anthropic-ai/sdk'
import { AnthropicInstrumentation } from '@arizeai/openinference-instrumentation-anthropic'
import { isDefaultExportSpan, LangfuseSpanProcessor, type LangfuseSpanProcessorParams } from '@langfuse/otel'
import { startActiveObservation } from '@langfuse/tracing'
import { diag, DiagConsoleLogger, DiagLogLevel } from '@opentelemetry/api'
import { NodeSDK } from '@opentelemetry/sdk-node'
import type { Tracer } from '../domain/ports'
import type { Config } from './config'

const INSTRUMENTATION = '@arizeai/openinference-instrumentation-anthropic'

const tracer: Tracer = {
  span(kind, name, input, work) {
    return startActiveObservation(name, async (observation) => {
      observation.update({ input })
      try {
        return await work(output => observation.update({ output }))
      } catch (error) {
        observation.update({ level: 'ERROR', statusMessage: error instanceof Error ? error.message : String(error) })
        throw error
      }
    }, { asType: kind as 'span' })
  },
}

/** Records each Anthropic SDK call and the spans of the application. Call this one time. */
export function startTracing(cfg: NonNullable<Config['langfuse']>, exporter?: LangfuseSpanProcessorParams['exporter']) {
  // A Langfuse server that does not respond must show in the log.
  diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.ERROR)
  const instrumentation = new AnthropicInstrumentation()
  instrumentation.manuallyInstrument(Anthropic)
  const processor = new LangfuseSpanProcessor({
    ...cfg,
    exporter,
    shouldExportSpan: ({ otelSpan }) => isDefaultExportSpan(otelSpan) || otelSpan.instrumentationScope.name === INSTRUMENTATION,
  })
  const sdk = new NodeSDK({
    instrumentations: [instrumentation],
    spanProcessors: [processor],
    // The instrumentation writes some attributes for each message. The default limit of 128 drops data.
    spanLimits: { attributeCountLimit: 100_000 },
    metricReaders: [],
    logRecordProcessors: [],
    // Host and process data are not necessary in a trace.
    autoDetectResources: false,
  })
  sdk.start()
  return { tracer, flush: () => processor.forceFlush(), shutdown: () => sdk.shutdown() }
}
