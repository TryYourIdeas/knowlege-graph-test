import type Anthropic from '@anthropic-ai/sdk'
import type { z } from 'zod'
import type { LlmClient } from '#core/domain/ports'

/** Gets data from the model through a tool call. It tries two times. */
export async function callTool<S extends z.ZodType>(llm: LlmClient, request: {
  model: string
  system: string
  content: string
  tool: Anthropic.Tool
  schema: S
  failure: (stopReason?: string) => Error
}): Promise<z.output<S>> {
  const { model, system, content, tool, schema, failure } = request
  for (let attempt = 0; attempt < 2; attempt++) {
    const message = await llm.create({
      model,
      max_tokens: 8000,
      system,
      tools: [tool],
      tool_choice: { type: 'auto' },
      messages: [{ role: 'user', content }],
    })
    if (message.stop_reason === 'max_tokens' || message.stop_reason === 'refusal') throw failure(message.stop_reason)
    const call = message.content.find(b => b.type === 'tool_use' && b.name === tool.name)
    const parsed = call?.type === 'tool_use' ? schema.safeParse(call.input) : undefined
    if (parsed?.success) return parsed.data
  }
  throw failure()
}
