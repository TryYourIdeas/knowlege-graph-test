import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { DirectoryError } from '../../apps/importer/domain/ingestion'
import { createFileSource } from '../../apps/importer/infrastructure/files'
import { pdfWithText } from './pdf'

let root: string
const files = createFileSource()
const names = async (dir: string) => (await files.scan(dir)).files.map(f => f.path.slice(root.length + 1))

beforeEach(async () => { root = await realpath(await mkdtemp(join(tmpdir(), 'kg-'))) })
afterEach(async () => { await chmod(join(root, 'locked'), 0o700).catch(() => {}); await rm(root, { recursive: true, force: true }) })

test('finds supported files in subdirectories and skips the others', async () => {
  for (const dir of ['sub', 'node_modules', '.hidden']) await mkdir(join(root, dir))
  for (const name of ['b.TXT', 'a.md', 'sub/c.pdf', 'd.docx', '.env.txt', 'node_modules/x.md', '.hidden/y.md']) {
    await writeFile(join(root, name), name)
  }
  await symlink(join(root, 'a.md'), join(root, 'link.md'))
  expect(await names(root)).toEqual(['a.md', 'b.TXT', 'sub/c.pdf'])
})

test('finds only the files of the directory itself without subfolders', async () => {
  await mkdir(join(root, 'sub'))
  for (const name of ['a.md', 'sub/c.md']) await writeFile(join(root, name), name)
  expect((await files.scan(root, false)).files.map(f => f.path)).toEqual([join(root, 'a.md')])
})

test('the hash changes with the content', async () => {
  await writeFile(join(root, 'a.md'), 'one')
  const first = (await files.scan(root)).files[0]!.hash
  await writeFile(join(root, 'a.md'), 'two')
  expect((await files.scan(root)).files[0]!.hash).not.toBe(first)
})

test.skipIf(process.getuid?.() === 0)('rejects when a subdirectory cannot be read', async () => {
  await mkdir(join(root, 'locked'))
  await chmod(join(root, 'locked'), 0o000)
  await expect(files.scan(root)).rejects.toThrow()
})

test.each(['docs', './docs', '/does/not/exist', ''])('rejects the directory %j', async (dir) => {
  await expect(files.scan(dir)).rejects.toThrow(DirectoryError)
})

test('rejects a file as directory', async () => {
  await writeFile(join(root, 'a.md'), 'x')
  await expect(files.scan(join(root, 'a.md'))).rejects.toThrow(DirectoryError)
})

test('reads the text of each PDF page', async () => {
  await writeFile(join(root, 'a.pdf'), pdfWithText('Hello from page one'))
  expect(await files.read(join(root, 'a.pdf'))).toEqual([{ text: 'Hello from page one', page: 1 }])
})

test('reads a text file as one page', async () => {
  await writeFile(join(root, 'a.md'), '# Title')
  expect(await files.read(join(root, 'a.md'))).toEqual([{ text: '# Title' }])
})

test('hash gives the same value as scan', async () => {
  await writeFile(join(root, 'a.md'), 'one')
  expect(await files.hash(join(root, 'a.md'))).toBe((await files.scan(root)).files[0]!.hash)
})
