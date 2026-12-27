import Anthropic from '@anthropic-ai/sdk'
import type { LlmClient } from '../domain/ports'
import type { Config } from './config'

export function createLlmClient(cfg: Config['llm']): LlmClient {
  // authToken: null stops the SDK from sending a token of the shell to a different endpoint.
  const client = new Anthropic({ baseURL: cfg.baseUrl, apiKey: cfg.apiKey, authToken: null })
  return {
    create: params => client.messages.create(params),
    stream(params, onText) {
      return client.messages.stream(params).on('text', onText).finalMessage()
    },
  }
}
