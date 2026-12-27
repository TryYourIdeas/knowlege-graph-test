import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

const MAX_CALLS = 10

/** A tool that an agent can use. `context` gives the tool what it can access. */
export function defineTool<S extends z.ZodType, C, R>(
  name: string, description: string, schema: S, run: (input: z.infer<S>, context: C) => Promise<R>,
) {
  return {
    definition: { name, description, input_schema: z.toJSONSchema(schema) as Anthropic.Tool.InputSchema },
    run: (input: unknown, context: C) => run(schema.parse(input), context),
  }
}

/** Calls the model and runs its tools until it gives an answer. The last call has no tools. */
export async function runToolLoop(
  call: (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>,
  params: Omit<Anthropic.MessageCreateParamsNonStreaming, 'messages' | 'tool_choice'>,
  messages: Anthropic.MessageParam[],
  runTool: (use: Anthropic.ToolUseBlock) => Promise<Anthropic.ToolResultBlockParam>,
): Promise<{ text: string } | { stopReason: string | null }> {
  for (let n = 1; ; n++) {
    const response = await call({ ...params, tool_choice: { type: n === MAX_CALLS ? 'none' : 'auto' }, messages })
    if (response.stop_reason === 'end_turn') {
      return { text: response.content.map(b => (b.type === 'text' ? b.text : '')).join('') }
    }
    if (response.stop_reason !== 'tool_use' || n === MAX_CALLS) return { stopReason: response.stop_reason }
    const results = []
    for (const block of response.content) {
      if (block.type === 'tool_use') results.push(await runTool(block))
    }
    messages.push({ role: 'assistant', content: response.content }, { role: 'user', content: results })
  }
}
