import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

const MAX_CALLS = 10
const ANSWER_NOW = 'You cannot search any more. Answer the question from the results above.'

/**
 * Puts the conversation and all tool results in one message that has no tool blocks. The question is at the end,
 * because a small model answers what it reads last.
 */
function plainRequest(messages: Anthropic.MessageParam[], reminder: string): Anthropic.MessageParam[] {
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
  const question = said.pop()!
  const parts = [said.join('\n'), 'Results of the searches:', found.join('\n'), `${ANSWER_NOW} ${reminder}`.trim(), question]
  return [{ role: 'user', content: parts.filter(Boolean).join('\n\n') }]
}

/** What a tool run gives back to the model. */
export interface ToolOutcome { content: string; is_error?: true }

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
  runTool: (use: Anthropic.ToolUseBlock) => Promise<ToolOutcome>,
  /** An instruction that the last call gets again. */
  reminder = '',
): Promise<{ text: string } | { failure: string }> {
  for (let n = 1; ; n++) {
    const { tools, ...plain } = params
    const response = await call(n === MAX_CALLS
      ? { ...plain, messages: plainRequest(messages, reminder) }
      : { ...plain, tools, tool_choice: { type: 'auto' }, messages })
    if (response.stop_reason === 'end_turn') {
      return { text: response.content.map(b => (b.type === 'text' ? b.text : '')).join('') }
    }
    if (response.stop_reason !== 'tool_use') return { failure: `The model stopped without an answer (${response.stop_reason})` }
    if (n === MAX_CALLS) return { failure: `The model used all ${MAX_CALLS} calls and gave no answer` }
    const results: Anthropic.ToolResultBlockParam[] = []
    for (const block of response.content) {
      if (block.type === 'tool_use') results.push({ type: 'tool_result', tool_use_id: block.id, ...await runTool(block) })
    }
    messages.push({ role: 'assistant', content: response.content }, { role: 'user', content: results })
  }
}
