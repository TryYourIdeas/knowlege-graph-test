import { render, screen, waitFor } from '@testing-library/vue'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { nextTick } from 'vue'
import ChatPanel from '../../apps/search/app/components/ChatPanel.vue'
import { expectAccessible } from './setup'

/** A fetch whose response body the test feeds in pieces. */
function stubStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c } })
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(body))
  vi.stubGlobal('fetch', fetch)
  return {
    fetch,
    send: (text: string) => controller.enqueue(new TextEncoder().encode(text)),
    line: (event: unknown) => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`)),
    close: () => controller.close(),
  }
}

const ask = async (text: string) => {
  await userEvent.type(screen.getByLabelText('Ask about your documents'), text)
  await userEvent.click(screen.getByRole('button', { name: 'Send' }))
}

test('shows tool steps, drops text before a tool call and shows the sources', async () => {
  const stream = stubStream()
  const { container } = render(ChatPanel)
  await ask('Who is Ada?')
  stream.line({ type: 'text', delta: 'Let me look.' })
  await screen.findByText('Let me look.')
  stream.line({ type: 'tool', name: 'search_entities', input: { query: 'Ada' } })
  await screen.findByText('search_entities: Ada')
  expect(screen.queryByText('Let me look.')).toBeNull()

  const done = JSON.stringify({ type: 'done', answer: 'Ada wrote notes. [1]', grounded: true, sources: [{ n: 1, chunkId: 'x-0', path: '/d/a.pdf', page: 3, text: 'Ada wrote the notes.' }] })
  stream.send(done.slice(0, 20))
  stream.send(`${done.slice(20)}\n`)
  stream.close()
  await screen.findByText('Ada wrote notes. [1]')
  screen.getByText('/d/a.pdf, page 3')
  screen.getByText('Ada wrote the notes.')
  expect(screen.queryByText('not grounded')).toBeNull()
  await expectAccessible(container)
})

test('labels an answer without sources', async () => {
  const stream = stubStream()
  render(ChatPanel)
  await ask('x')
  stream.line({ type: 'done', answer: 'The graph has no answer.', sources: [], grounded: false })
  stream.close()
  await screen.findByText('not grounded')
})

test('shows the answer as text, not as HTML', async () => {
  const stream = stubStream()
  const { container } = render(ChatPanel)
  await ask('x')
  stream.line({ type: 'done', answer: '<img src=x onerror=alert(1)>', sources: [], grounded: false })
  stream.close()
  await screen.findByText('<img src=x onerror=alert(1)>')
  expect(container.querySelector('img')).toBeNull()
})

test('sends the history and clears it on request', async () => {
  let stream = stubStream()
  const view = render(ChatPanel)
  await ask('first')
  stream.line({ type: 'done', answer: 'one', sources: [], grounded: false })
  stream.close()
  await screen.findByText('one')
  stream = stubStream()
  await ask('second')
  expect(JSON.parse(stream.fetch.mock.calls[0]![1].body as string).messages).toEqual([
    { role: 'user', content: 'first' }, { role: 'assistant', content: 'one' }, { role: 'user', content: 'second' },
  ])
  await view.rerender({ resetKey: 1 })
  await nextTick()
  expect(screen.queryByText('first')).toBeNull()
  stream.line({ type: 'done', answer: 'late', sources: [], grounded: false })
  await nextTick()
  expect(screen.queryByText('late')).toBeNull()
  expect((screen.getByLabelText('Ask about your documents') as HTMLInputElement).disabled).toBe(false)
})

test('shows an error when the request fails', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ message: 'Cannot connect to Neo4j.' }), { status: 503 }))
  render(ChatPanel)
  await ask('x')
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Cannot connect to Neo4j.'))
})

test('shows an error when the stream ends without an answer', async () => {
  const stream = stubStream()
  render(ChatPanel)
  await ask('x')
  stream.close()
  await screen.findByRole('alert')
})

test('sends the selected files and says that the chat is limited to them', async () => {
  const stream = stubStream()
  const { container } = render(ChatPanel, { props: { files: ['/d/a.md', '/d/b.md'] } })
  screen.getByText('The chat is limited to 2 selected files.')
  await ask('x')
  expect(JSON.parse(stream.fetch.mock.calls[0]![1].body as string).files).toEqual(['/d/a.md', '/d/b.md'])
  await expectAccessible(container)
})

test('says nothing and sends no files without a selection', async () => {
  const stream = stubStream()
  render(ChatPanel, { props: { files: [] } })
  expect(screen.queryByText(/limited to/)).toBeNull()
  await ask('x')
  expect(JSON.parse(stream.fetch.mock.calls[0]![1].body as string).files).toEqual([])
})

// Answers about other files must not reach the model.
test('labels each answer with its files and sends only the history of the same selection', async () => {
  const view = render(ChatPanel, { props: { files: [] as string[] } })
  const turn = async (question: string, answer: string) => {
    const stream = stubStream()
    await ask(question)
    stream.line({ type: 'done', answer, sources: [], grounded: false })
    stream.close()
    await screen.findByText(answer)
    return JSON.parse(stream.fetch.mock.calls[0]![1].body as string).messages.map((m: { content: string }) => m.content)
  }
  await turn('about all', 'all answer')
  await view.rerender({ files: ['/d/a'] })
  expect(await turn('about a', 'a answer')).toEqual(['about a'])
  await view.rerender({ files: [] })
  expect(await turn('all again', 'second')).toEqual(['about all', 'all answer', 'all again'])
  expect(screen.getAllByText(/^(All files|1 file)$/).map(e => e.textContent)).toEqual(['All files', '1 file', 'All files'])
})
