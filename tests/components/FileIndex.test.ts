import { render, screen } from '@testing-library/vue'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import FileIndex from '#core/app/components/FileIndex.vue'
import { expectAccessible } from './setup'

const files = [
  { path: '/home/me/docs/sub/a.md', directory: '/home/me/docs', status: 'indexed' as const, addedAt: '2026-12-26T10:00:00Z', title: 'Notes on engines', topics: ['Computing', 'History'] },
  { path: '/home/me/other/b.pdf', directory: '/home/me/other', status: 'failed' as const, error: 'No text found', addedAt: '2026-12-26T11:00:00Z', topics: [] },
]
const removeButton = () => screen.getByRole('button', { name: 'Remove selected' }) as HTMLButtonElement
const setup = (remove = vi.fn(async (_paths: string[]) => true)) => ({ remove, ...render(FileIndex, { props: { files, remove, busy: false } }) })

test('shows only the title and status, and the file name without a title', async () => {
  const { container } = setup()
  expect(screen.getAllByRole('columnheader').map(h => h.textContent!.trim())).toEqual(['', 'Title', 'Status'])
  screen.getByRole('link', { name: 'Notes on engines' })
  screen.getByRole('link', { name: 'b.pdf' })
  screen.getByText('indexed')
  screen.getByText('failed')
  expect(screen.queryByRole('tooltip')).toBeNull()
  await expectAccessible(container)
})

test('opens the file in a new tab from its title', () => {
  setup()
  const link = screen.getByRole('link', { name: 'Notes on engines' })
  expect(link.getAttribute('href')).toBe('/api/files/content?path=%2Fhome%2Fme%2Fdocs%2Fsub%2Fa.md')
  expect(link.getAttribute('target')).toBe('_blank')
})

test('shows the other data while the pointer is on a title', async () => {
  const { container } = setup()
  const link = screen.getByRole('link', { name: 'Notes on engines' })
  await userEvent.hover(link)
  const panel = screen.getByRole('tooltip')
  for (const text of ['sub/a.md', '/home/me/docs', 'Computing, History', new Date(files[0]!.addedAt).toLocaleString()]) {
    expect(panel.textContent).toContain(text)
  }
  await expectAccessible(container)
  await userEvent.unhover(link)
  expect(screen.queryByRole('tooltip')).toBeNull()
})

test('shows the panel with the keyboard, with the error of a failed file, and Escape closes it', async () => {
  setup()
  screen.getByRole('link', { name: 'b.pdf' }).focus()
  expect((await screen.findByRole('tooltip')).textContent).toContain('No text found')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('tooltip')).toBeNull()
})

test('cannot remove without a selection or while busy', async () => {
  const { rerender } = setup()
  expect(removeButton().disabled).toBe(true)
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Notes on engines' }))
  expect(removeButton().disabled).toBe(false)
  await rerender({ busy: true })
  expect(removeButton().disabled).toBe(true)
})

test('removes the selected files after confirmation', async () => {
  vi.stubGlobal('confirm', () => true)
  const { remove, emitted } = setup()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select all files' }))
  await userEvent.click(removeButton())
  expect(remove).toHaveBeenCalledWith(files.map(f => f.path))
  expect(emitted('removed')).toHaveLength(1)
  expect(removeButton().disabled).toBe(true)
})

test('sends nothing when the user refuses', async () => {
  vi.stubGlobal('confirm', () => false)
  const { remove, emitted } = setup()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Notes on engines' }))
  await userEvent.click(removeButton())
  expect(remove).not.toHaveBeenCalled()
  expect(emitted('removed')).toBeUndefined()
})

test('keeps the selection when the removal fails', async () => {
  vi.stubGlobal('confirm', () => true)
  const { emitted } = setup(vi.fn(async () => false))
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Notes on engines' }))
  await userEvent.click(removeButton())
  expect(emitted('removed')).toBeUndefined()
  expect(removeButton().disabled).toBe(false)
})

test('gives the selected files to the page', async () => {
  const { emitted } = setup()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Notes on engines' }))
  expect(emitted('update:selected').at(-1)).toEqual([[files[0]!.path]])
})

const search = () => screen.getByRole('searchbox', { name: 'Filter by title or topic' })
const titles = () => screen.queryAllByRole('link').map(l => l.textContent)

test.each([
  ['ENGINES', ['Notes on engines']],
  ['histo', ['Notes on engines']],
  ['b.pdf', ['b.pdf']],
  ['  ', ['Notes on engines', 'b.pdf']],
  // The path and the folder are not part of the filter.
  ['other', []],
])('filters by text in the title or a topic: %j', async (text, shown) => {
  const { container } = setup()
  await userEvent.type(search(), text)
  expect(titles()).toEqual(shown)
  if (!shown.length) screen.getByText('No file matches the filter.')
  await expectAccessible(container)
})

test('keeps hidden files selected, and says so', async () => {
  const confirm = vi.fn((_message: string) => false)
  vi.stubGlobal('confirm', confirm)
  const { emitted } = setup()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select b.pdf' }))
  await userEvent.type(search(), 'engines')
  screen.getByText('1 selected (1 hidden by the filter)')
  expect(emitted('update:selected').at(-1)).toEqual([[files[1]!.path]])
  await userEvent.click(removeButton())
  expect(confirm.mock.calls[0]![0]).toContain('1 of them is hidden by the filter.')
})

test('selects and clears only the files that the filter shows', async () => {
  const { emitted } = setup()
  const all = () => screen.getByRole('checkbox', { name: 'Select all files' })
  const selection = () => emitted('update:selected').at(-1)![0]
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select b.pdf' }))
  await userEvent.type(search(), 'engines')
  await userEvent.click(all())
  expect(selection()).toEqual([files[1]!.path, files[0]!.path])
  await userEvent.click(all())
  expect(selection()).toEqual([files[1]!.path])
})

test('without a removal function there is no removal button', () => {
  render(FileIndex, { props: { files } })
  expect(screen.queryByRole('button', { name: 'Remove selected' })).toBeNull()
  screen.getByRole('checkbox', { name: 'Select Notes on engines' })
})

test.each([
  ['with', vi.fn(async () => true), 'No files. Add a folder.'],
  ['without', undefined, 'No files. Add them in the importer.'],
])('an empty list %s a removal function says where to add files', (_name, remove, text) => {
  render(FileIndex, { props: { files: [], remove } })
  screen.getByText(text)
})
