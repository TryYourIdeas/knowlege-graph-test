import { reactive, ref } from 'vue'
import type { ChatEvent, ChatMessage, Source } from '../../shared/types'
import { request } from './request'

export interface Turn {
  question: string
  steps: string[]
  answer: string
  sources: Source[]
  done: boolean
  grounded: boolean
  error: string
}

async function* readLines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    const lines = (buffer + decoder.decode(value, { stream: true })).split('\n')
    buffer = lines.pop()!
    yield* lines.filter(Boolean)
  }
  if (buffer) yield buffer
}

function apply(turn: Turn, event: ChatEvent) {
  if (event.type === 'text') turn.answer += event.delta
  else if (event.type === 'tool') {
    turn.answer = ''
    turn.steps.push(`${event.name}: ${Object.values((event.input ?? {}) as object).join(', ')}`)
  } else if (event.type === 'done') {
    Object.assign(turn, { answer: event.answer, sources: event.sources, grounded: event.grounded, done: true })
  } else turn.error = event.message
}

export function useChat() {
  const turns = ref<Turn[]>([])
  const pending = ref(false)
  let current: AbortController | undefined

  const history = (): ChatMessage[] => turns.value
    .filter(t => t.done && t.answer)
    .flatMap(t => [{ role: 'user', content: t.question }, { role: 'assistant', content: t.answer }])

  async function send(question: string) {
    const messages: ChatMessage[] = [...history(), { role: 'user', content: question }]
    const turn = reactive<Turn>({ question, steps: [], answer: '', sources: [], done: false, grounded: false, error: '' })
    turns.value.push(turn)
    const controller = current = new AbortController()
    pending.value = true
    try {
      const response = await request('/api/chat', { messages }, controller.signal)
      for await (const line of readLines(response.body!)) {
        if (controller.signal.aborted) return
        apply(turn, JSON.parse(line))
      }
      if (!turn.done && !turn.error) turn.error = 'The connection closed before the answer was complete.'
    } catch (error) {
      turn.error = (error as Error).message
    } finally {
      if (current === controller) pending.value = false
    }
  }

  /** Old answers can contain facts of files that are gone. */
  function clear() {
    current?.abort()
    current = undefined
    turns.value = []
    pending.value = false
  }

  return { turns, pending, send, clear }
}
