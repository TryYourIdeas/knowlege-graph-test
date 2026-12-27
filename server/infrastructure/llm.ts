import Anthropic from '@anthropic-ai/sdk'
import type { LlmClient } from '../domain/ports'
import type { Config } from './config'
import { reportOutages } from './unavailable'

/** No connection, or an answer that says "later". A different error is the fault of the request. */
const isOutage = (error: unknown) => error instanceof Anthropic.APIConnectionError
  || (error instanceof Anthropic.APIError && [429, 502, 503, 504, 529].includes(error.status!))

export function createLlmClient(cfg: Config['llm']): LlmClient {
  // authToken: null stops the SDK from sending a token of the shell to a different endpoint.
  const client = new Anthropic({ baseURL: cfg.baseUrl, apiKey: cfg.apiKey, authToken: null })
  return reportOutages<LlmClient>({
    create: params => client.messages.create(params),
    stream(params, onText) {
      return client.messages.stream(params).on('text', onText).finalMessage()
    },
  }, isOutage)
}
