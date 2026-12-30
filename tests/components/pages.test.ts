import { render, screen } from '@testing-library/vue'
import { expect, test, vi } from 'vitest'
import ImporterApp from '../../apps/importer/app/app.vue'
import SearchApp from '../../apps/search/app/app.vue'
import { expectAccessible } from './setup'

const files = [{ path: '/d/a.md', directory: '/d', status: 'indexed', addedAt: '2026-12-26T10:00:00Z', title: 'Notes', topics: [] }]

function stubs(list: () => Response = () => new Response(JSON.stringify(files))) {
  vi.stubGlobal('useHead', () => {})
  vi.stubGlobal('fetch', async (url: string) => (url === '/api/ingestion'
    ? new Response(JSON.stringify({ running: false, total: 0, done: 0, failed: [], revision: 0 }))
    : list()))
}

test('the importer page adds folders and removes files, without a chat', async () => {
  stubs()
  const { container } = render(ImporterApp)
  await screen.findByRole('link', { name: 'Notes' })
  screen.getByRole('heading', { level: 1, name: 'Knowledge graph importer' })
  screen.getByRole('button', { name: 'Add folder' })
  screen.getByRole('button', { name: 'Remove selected' })
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  await expectAccessible(container)
})

test('the search page has the file list and the chat, and cannot change the files', async () => {
  stubs()
  const { container } = render(SearchApp)
  await screen.findByRole('link', { name: 'Notes' })
  screen.getByRole('heading', { level: 1, name: 'Knowledge graph chat' })
  screen.getByRole('button', { name: 'Send' })
  expect(screen.queryByRole('button', { name: 'Add folder' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Remove selected' })).toBeNull()
  await expectAccessible(container)
})

test('the search page shows why it cannot read the files', async () => {
  stubs(() => new Response(JSON.stringify({ message: 'Cannot connect to Neo4j.' }), { status: 503 }))
  render(SearchApp)
  expect((await screen.findByRole('alert')).textContent).toContain('Cannot connect to Neo4j.')
})
