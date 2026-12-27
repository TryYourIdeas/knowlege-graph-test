import type Anthropic from '@anthropic-ai/sdk'
import type { LlmClient, Tracer } from '../../server/domain/ports'

export const toolUse = (name: string, input: unknown, id = 't1') =>
  ({ type: 'tool_use', id, name, input }) as Anthropic.ToolUseBlock
export const textBlock = (text: string) => ({ type: 'text', text }) as Anthropic.TextBlock
export const reply = (content: Anthropic.ContentBlock[], stop_reason: Anthropic.StopReason = 'tool_use') =>
  ({ content, stop_reason }) as Anthropic.Message

/** Returns the scripted replies in order and records each request. */
export function fakeLlm(replies: Anthropic.Message[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = []
  const next = async (params: Anthropic.MessageCreateParamsNonStreaming) => {
    requests.push(structuredClone(params))
    const message = replies.shift()
    if (!message) throw new Error('No scripted reply')
    return message
  }
  const llm: LlmClient = {
    create: next,
    async stream(params, onText) {
      const message = await next(params)
      for (const block of message.content) if (block.type === 'text') onText(block.text)
      return message
    },
  }
  return { llm, requests }
}

/** Records each span with its input and its last output. */
export function fakeTracer() {
  const spans: { kind: string; name: string; input: unknown; output?: unknown; failure?: string }[] = []
  const tracer: Tracer = {
    span(kind, name, input, work) {
      const span: typeof spans[number] = { kind, name, input }
      spans.push(span)
      return work((output, failure) => {
        span.output = output
        if (failure) span.failure = failure
      })
    },
  }
  return { tracer, spans }
}
