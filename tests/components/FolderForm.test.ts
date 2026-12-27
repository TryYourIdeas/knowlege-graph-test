import { render, screen } from '@testing-library/vue'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import FolderForm from '../../app/components/FolderForm.vue'
import { expectAccessible } from './setup'

const idle = { running: false, total: 0, done: 0, revision: 0, failed: [] }

test('submits the path', async () => {
  const { emitted, container } = render(FolderForm, { props: { job: idle } })
  await userEvent.type(screen.getByLabelText('Folder path'), '  /home/me/docs  ')
  await userEvent.click(screen.getByRole('button', { name: 'Add folder' }))
  expect(emitted('add')).toEqual([['/home/me/docs']])
  await expectAccessible(container)
})

test('shows progress and is disabled while a job runs', async () => {
  const job = { running: true, total: 8, done: 2, revision: 0, failed: [{ path: '/d/bad.pdf', error: 'No text found (scanned PDF?)' }] }
  const { container } = render(FolderForm, { props: { job } })
  expect((screen.getByRole('button', { name: 'Add folder' }) as HTMLButtonElement).disabled).toBe(true)
  screen.getByText('Processing 3 of 8 files')
  screen.getByRole('progressbar', { name: 'Processing 3 of 8 files' })
  screen.getByText(/bad\.pdf.*No text found/)
  await expectAccessible(container)
})

test('shows the server error and the job error', () => {
  render(FolderForm, { props: { job: { ...idle, error: 'EACCES: permission denied' }, error: 'Directory not found: /x' } })
  expect(screen.getAllByRole('alert').map(a => a.textContent)).toEqual(['Directory not found: /x', 'EACCES: permission denied'])
})
