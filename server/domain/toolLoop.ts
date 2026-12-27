import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

const MAX_CALLS = 10
const ANSWER_NOW = 'You cannot search any more. Answer the last question now from these results. Say what they do not show.'

/** Puts the conversation and all tool results in one message that has no tool blocks. */
function plainRequest(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const said: string[] = []
  const found: string[] = []
  const uses = new Map<string, string>()
  for (const { role, content } of messages) {
    if (typeof content === 'string') {
      said.push(`${role === 'user' ? 'Question' : 'Answer'}: ${content}`)
      continue
    }
    for (const block of content) {
      if (block.type === 'tool_use') uses.set(block.id, `${block.name} ${JSON.stringify(block.input)}`)
      if (block.type === 'tool_result') found.push(`${uses.get(block.tool_use_id)}: ${String(block.content)}`)
    }
  }
  return [{ role: 'user', content: [said.join('\n'), 'Results of the searches:', found.join('\n'), ANSWER_NOW].join('\n\n') }]
}

/** A tool that an agent can use. `context` gives the tool what it can access. */
export function defineTool<S extends z.ZodType, C, R>(
  name: string, description: string, schema: S, run: (input: z.infer<S>, context: C) => Promise<R>,
) {
  return {
    definition: { name, description, input_schema: z.toJSONSchema(schema) as Anthropic.Tool.InputSchema },
    run: (input: unknown, context: C) => run(schema.parse(input), context),
  }
}

/**
 * Calls the model and runs its tools until it gives an answer. The last call is a plain request without tools,
 * because some model servers ignore `tool_choice: none`.
 */
export async function runToolLoop(
  call: (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>,
  params: Omit<Anthropic.MessageCreateParamsNonStreaming, 'messages' | 'tool_choice'>,
  messages: Anthropic.MessageParam[],
  runTool: (use: Anthropic.ToolUseBlock) => Promise<Anthropic.ToolResultBlockParam>,
): Promise<{ text: string } | { failure: string }> {
  for (let n = 1; ; n++) {
    const { tools, ...plain } = params
    const response = await call(n === MAX_CALLS
      ? { ...plain, messages: plainRequest(messages) }
      : { ...plain, tools, tool_choice: { type: 'auto' }, messages })
    if (response.stop_reason === 'end_turn') {
      return { text: response.content.map(b => (b.type === 'text' ? b.text : '')).join('') }
    }
    if (response.stop_reason !== 'tool_use') return { failure: `The model stopped without an answer (${response.stop_reason})` }
    if (n === MAX_CALLS) return { failure: `The model used all ${MAX_CALLS} calls and gave no answer` }
    const results = []
    for (const block of response.content) {
      if (block.type === 'tool_use') results.push(await runTool(block))
    }
    messages.push({ role: 'assistant', content: response.content }, { role: 'user', content: results })
  }
}
