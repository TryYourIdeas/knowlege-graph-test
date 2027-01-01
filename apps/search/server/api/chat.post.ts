import { z } from 'zod'
import type { ChatEvent } from '../../shared/types'
import { runAgent } from '../../domain/agent'

const Body = z.object({
  files: z.array(z.string()).optional(),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(20000) })).min(1),
})

export default defineEventHandler(async (event) => {
  const { messages, files } = await readValidatedBody(event, Body.parse)
  const { graph, llm, config, tracer } = await useContainer()
  setResponseHeader(event, 'content-type', 'application/x-ndjson; charset=utf-8')

  const encoder = new TextEncoder()
  let open = true
  return sendStream(event, new ReadableStream({
    async start(controller) {
      const emit = (e: ChatEvent) => { if (open) controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`)) }
      try {
        await runAgent({ llm, graph, model: config.llm.searchModel, tracer, files }, messages, emit)
      } catch (error) {
        console.error(error)
        emit({ type: 'error', message: 'The answer failed. Make sure that the LLM endpoint and Neo4j are available.' })
      }
      if (open) controller.close()
    },
    cancel() { open = false },
  }))
})
