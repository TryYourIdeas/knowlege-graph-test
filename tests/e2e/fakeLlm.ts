// A small stand-in for the Anthropic Messages API with scripted replies.
import { createServer, type ServerResponse } from 'node:http'

type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown }

function reply(body: any): Block[] {
  const last = body.messages.at(-1)
  if (body.tools?.[0]?.name === 'record_graph') {
    const name = /Ada/.test(last.content) ? 'Ada Lovelace' : 'Grace Hopper'
    return [{ type: 'tool_use', id: 'r1', name: 'record_graph', input: { entities: [{ name, type: 'Person', description: 'A pioneer' }], relationships: [] } }]
  }
  if (body.tools?.[0]?.name === 'record_summary') {
    const name = /Ada/.test(last.content) ? 'Ada' : 'Grace'
    return [{ type: 'tool_use', id: 't1', name: 'record_summary', input: { title: `Notes about ${name}`, topics: ['Computing'] } }]
  }
  if (typeof last.content === 'string') {
    return [{ type: 'tool_use', id: 's1', name: 'search_chunks', input: { query: 'Ada' } }]
  }
  const [hit] = JSON.parse(last.content[0].content)
  return [{ type: 'text', text: hit ? `Ada wrote notes. [c:${hit.id}]` : 'The graph has no answer.' }]
}

function stream(res: ServerResponse, message: { content: Block[]; stop_reason: string }) {
  const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  send('message_start', { message: { ...message, content: [], stop_reason: null } })
  message.content.forEach((block, index) => {
    const isText = block.type === 'text'
    send('content_block_start', { index, content_block: isText ? { type: 'text', text: '' } : { ...block, input: {} } })
    send('content_block_delta', { index, delta: isText ? { type: 'text_delta', text: block.text } : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
    send('content_block_stop', { index })
  })
  send('message_delta', { delta: { stop_reason: message.stop_reason }, usage: { output_tokens: 1 } })
  send('message_stop', {})
  res.end()
}

export const server = createServer(async (req, res) => {
  if (req.method !== 'POST') return res.end('ok')
  let raw = ''
  for await (const part of req) raw += part
  const body = JSON.parse(raw)
  const content = reply(body)
  const message = {
    id: 'msg', type: 'message', role: 'assistant', model: body.model, content,
    stop_reason: content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn',
    usage: { input_tokens: 1, output_tokens: 1 },
  }
  if (body.stream) return stream(res, message)
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify(message))
})

if (import.meta.main) server.listen(Number(process.env.FAKE_LLM_PORT ?? 7160), '127.0.0.1')
