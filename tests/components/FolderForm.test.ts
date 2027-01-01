import { render, screen } from '@testing-library/vue'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import FolderForm from '../../apps/importer/app/components/FolderForm.vue'
import { expectAccessible } from './setup'

const idle = { running: false, total: 0, done: 0, revision: 0, failed: [] }

test('submits the path', async () => {
  const { emitted, container } = render(FolderForm, { props: { job: idle } })
  await userEvent.type(screen.getByLabelText('Folder path'), '  /home/me/docs  ')
  await userEvent.click(screen.getByRole('button', { name: 'Add folder' }))
  expect(emitted('add')).toEqual([['/home/me/docs', true]])
  await expectAccessible(container)
})

test('has a checked box for subfolders below the path, and submits its value', async () => {
  const { emitted } = render(FolderForm, { props: { job: idle } })
  const box = screen.getByRole('checkbox', { name: 'Include subfolders' }) as HTMLInputElement
  expect(box.checked).toBe(true)
  expect(screen.getByLabelText('Folder path').compareDocumentPosition(box)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  await userEvent.click(box)
  await userEvent.type(screen.getByLabelText('Folder path'), '/d{Enter}')
  expect(emitted('add')).toEqual([['/d', false]])
})

test('shows progress, and can add a folder while a job runs', async () => {
  const job = { running: true, total: 8, done: 2, revision: 0, failed: [{ path: '/d/bad.pdf', error: 'No text found (scanned PDF?)' }] }
  const { container } = render(FolderForm, { props: { job } })
  expect((screen.getByRole('button', { name: 'Add folder' }) as HTMLButtonElement).disabled).toBe(false)
  screen.getByText('Processing 3 of 8 files')
  screen.getByRole('progressbar', { name: 'Processing 3 of 8 files' })
  screen.getByText('25%')
  screen.getByText(/bad\.pdf.*No text found/)
  await expectAccessible(container)
})

test.each([
  [{ path: '/d/sub/report.pdf', step: 'reading' as const }, 'report.pdf: reading the file'],
  [{ path: '/d/report.pdf', step: 'extracting' as const, passages: { done: 12, total: 40 } }, 'report.pdf: extracting the graph, 12 of 40 passages'],
  [{ path: '/d/report.pdf', step: 'saving' as const }, 'report.pdf: saving to the graph'],
  [{ path: '/d/report.pdf', step: 'waiting' as const }, 'report.pdf: waiting before the import'],
])('shows the current task below the progress bar: %j', async (current, text) => {
  const { container } = render(FolderForm, { props: { job: { ...idle, running: true, total: 8, current } } })
  const bar = screen.getByRole('progressbar')
  expect(bar.compareDocumentPosition(screen.getByText(text))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  await expectAccessible(container)
})

test('shows the server error and the job error', () => {
  render(FolderForm, { props: { job: { ...idle, error: 'EACCES: permission denied' }, error: 'Directory not found: /x' } })
  expect(screen.getAllByRole('alert').map(a => a.textContent)).toEqual(['Directory not found: /x', 'EACCES: permission denied'])
})

test('shows no percentage before the folder is read', () => {
  render(FolderForm, { props: { job: { ...idle, running: true } } })
  expect(screen.queryByText(/%/)).toBeNull()
})
