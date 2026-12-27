import { render, screen } from '@testing-library/vue'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import FileIndex from '../../app/components/FileIndex.vue'
import { expectAccessible } from './setup'

const files = [
  { path: '/home/me/docs/sub/a.md', directory: '/home/me/docs', status: 'indexed' as const, addedAt: '2026-12-26T10:00:00Z' },
  { path: '/home/me/other/b.pdf', directory: '/home/me/other', status: 'failed' as const, error: 'No text found', addedAt: '2026-12-26T11:00:00Z' },
]
const removeButton = () => screen.getByRole('button', { name: 'Remove selected' }) as HTMLButtonElement
const setup = (remove = vi.fn(async (_paths: string[]) => true)) => ({ remove, ...render(FileIndex, { props: { files, remove, busy: false } }) })

test('shows the file, folder and status of each row', async () => {
  const { container } = setup()
  screen.getByText('sub/a.md')
  screen.getByText('/home/me/other')
  screen.getByText('indexed')
  screen.getByText('failed')
  screen.getByText('No text found')
  await expectAccessible(container)
})

test('cannot remove without a selection or while busy', async () => {
  const { rerender } = setup()
  expect(removeButton().disabled).toBe(true)
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select sub/a.md' }))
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
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select sub/a.md' }))
  await userEvent.click(removeButton())
  expect(remove).not.toHaveBeenCalled()
  expect(emitted('removed')).toBeUndefined()
})

test('keeps the selection when the removal fails', async () => {
  vi.stubGlobal('confirm', () => true)
  const { emitted } = setup(vi.fn(async () => false))
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select sub/a.md' }))
  await userEvent.click(removeButton())
  expect(emitted('removed')).toBeUndefined()
  expect(removeButton().disabled).toBe(false)
})
