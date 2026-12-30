import { chmod, mkdir, mkdtemp, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createOriginalStore } from '#core/infrastructure/originals'

let root: string
let copies: string
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'kg-originals-')))
  copies = join(root, 'copies')
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

async function source(name: string, content: string | Buffer = 'x') {
  const path = join(root, name)
  await writeFile(path, content)
  return path
}
const mode = async (path: string) => (await stat(path)).mode & 0o777

describe('original store', () => {
  test('save then read gives the same bytes', async () => {
    const store = createOriginalStore(copies)
    const path = await source('x.pdf', Buffer.from([0, 1, 255]))
    await store.save(path)
    expect(await store.read(path)).toEqual(Buffer.from([0, 1, 255]))
    expect(await store.has(path)).toBe(true)
    expect(await store.has(join(root, 'y.pdf'))).toBe(false)
  })

  test('the copy name has 64 hex characters', async () => {
    await createOriginalStore(copies).save(await source('private name.md'))
    expect(await readdir(copies)).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/)])
  })

  test('only the owner can read the copies, also in a folder that already exists', async () => {
    await mkdir(copies)
    await chmod(copies, 0o775)
    const path = await source('x.md')
    await chmod(path, 0o644)
    await createOriginalStore(copies).save(path)
    expect(await mode(copies)).toBe(0o700)
    expect(await mode(join(copies, (await readdir(copies))[0]!))).toBe(0o600)
  })

  test('two saves of one file at the same time both succeed', async () => {
    const store = createOriginalStore(copies)
    const path = await source('x.md')
    await Promise.all([store.save(path), store.save(path), store.save(path)])
    expect(await readdir(copies)).toHaveLength(1)
  })

  test('a save that fails leaves no temporary file', async () => {
    const store = createOriginalStore(copies)
    const path = await source('x.md')
    await store.save(path)
    const [name] = await readdir(copies)
    // A folder in the place of the copy makes the last step of the save fail.
    await rm(join(copies, name!))
    await mkdir(join(copies, name!, 'inside'), { recursive: true })
    await expect(store.save(path)).rejects.toThrow()
    expect(await readdir(copies)).toEqual([name])
  })

  test('does not copy a link that replaced the file', async () => {
    const link = join(root, 'link.md')
    await symlink(await source('secret'), link)
    await expect(createOriginalStore(copies).save(link)).rejects.toThrow('The file moved')
  })

  test('remove deletes the copy, and an absent copy does not fail', async () => {
    const store = createOriginalStore(copies)
    const path = await source('x.md')
    await store.save(path)
    await store.remove([path, join(root, 'never.md')])
    expect(await readdir(copies)).toEqual([])
  })
})

test('the save of an absent file fails with ENOENT, and a problem with the folder has no code', async () => {
  const store = createOriginalStore(copies)
  await expect(store.save(join(root, 'gone.md'))).rejects.toMatchObject({ code: 'ENOENT' })
  const path = await source('x.md')
  await writeFile(copies, 'a file, not a folder')
  const error = await store.save(path).catch(e => e)
  expect(error.message).toContain('The copy of the file cannot be saved')
  expect(error.code).toBeUndefined()
})
