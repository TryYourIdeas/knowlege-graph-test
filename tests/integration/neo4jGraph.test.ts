import neo4j from 'neo4j-driver'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import type { Chunk, Extraction } from '../../server/domain/ports'
import { createNeo4jGraph } from '../../server/infrastructure/neo4jGraph'

// Only the test database. The user's database is on port 7475.
const cfg = { uri: 'bolt://localhost:7476', user: 'neo4j', password: 'test-password' }
const graph = createNeo4jGraph(cfg)
const driver = neo4j.driver(cfg.uri, neo4j.auth.basic(cfg.user, cfg.password))
const count = async (query: string) =>
  Number((await driver.executeQuery(query)).records[0]!.get(0))

const doc = (path: string, hash = 'h1') => ({ path, directory: '/d', hash, addedAt: '2026-12-26T00:00:00Z' })
const chunk = (id: string, text: string): Chunk => ({ id, position: 0, text })
const person = (name: string) => ({ name, type: 'Person' as const, description: `${name} described` })
const extraction = (names: string[], rels: [string, string][] = []): Extraction => ({
  entities: names.map(person),
  relationships: rels.map(([source, target]) => ({ source, target, type: 'knows', description: 'd' })),
})

beforeAll(async () => { await graph.init() })
beforeEach(async () => { await driver.executeQuery('MATCH (n) DETACH DELETE n') })
afterAll(async () => { await graph.close(); await driver.close() })

const addTwo = async () => {
  await graph.replaceDocument(doc('/d/a'), [{ chunk: chunk('a-0', 'Ada met Babbage'), extraction: extraction(['Ada', 'Babbage', 'Carl'], [['Ada', 'Babbage']]) }])
  await graph.replaceDocument(doc('/d/b'), [{ chunk: chunk('b-0', 'ADA and Babbage again'), extraction: extraction(['ADA', 'Babbage']) }])
}

describe('neo4j graph', () => {
  test('joins entities with the same name and type', async () => {
    await addTwo()
    const [ada, ...rest] = await graph.searchEntities('ada', 10)
    expect(rest).toEqual([])
    expect(ada!.descriptions.map(d => d.chunkId).sort()).toEqual(['a-0', 'b-0'])
  })

  test('removes one document and only its data', async () => {
    await addTwo()
    await graph.removeDocuments(['/d/a'])
    expect((await graph.listFiles()).map(f => f.path)).toEqual(['/d/b'])
    expect(await count('MATCH (c:Chunk) RETURN count(c)')).toBe(1)
    // Ada and Babbage stay, but their relationship came from a.
    expect(await count('MATCH (e:Entity) RETURN count(e)')).toBe(2)
    expect(await count('MATCH ()-[r:RELATES_TO]->() RETURN count(r)')).toBe(0)
    expect((await graph.searchEntities('ada', 10))[0]!.descriptions.map(d => d.chunkId)).toEqual(['b-0'])
  })

  test('replaces a document without copies', async () => {
    await addTwo()
    await graph.replaceDocument(doc('/d/a', 'h2'), [{ chunk: chunk('a-0', 'new'), extraction: extraction(['Ada']) }])
    expect(await count('MATCH (d:Document) RETURN count(d)')).toBe(2)
    expect(await count('MATCH (c:Chunk) RETURN count(c)')).toBe(2)
    expect(await count('MATCH (e:Entity) RETURN count(e)')).toBe(2)
    expect((await graph.listFiles()).find(f => f.path === '/d/a')!.hash).toBe('h2')
  })

  test('markFailed removes the old content of the file only', async () => {
    await addTwo()
    await graph.markFailed(doc('/d/a'), 'broken')
    const file = (await graph.listFiles()).find(f => f.path === '/d/a')!
    expect(file).toMatchObject({ status: 'failed', error: 'broken' })
    expect(await graph.readChunks(['a-0', 'b-0'])).toMatchObject([{ id: 'b-0' }])
    expect(await count('MATCH (e:Entity) RETURN count(e)')).toBe(2)
  })

  test('markFailed records a new file', async () => {
    await graph.markFailed(doc('/d/new'), 'broken')
    expect(await graph.listFiles()).toEqual([{ path: '/d/new', directory: '/d', status: 'failed', error: 'broken', addedAt: '2026-12-26T00:00:00Z', hash: '', topics: [] }])
  })

  const file = async (path: string) => (await graph.listFiles()).find(f => f.path === path)!

  test('stores a title and topics, and keeps one node for each topic', async () => {
    await addTwo()
    await graph.setSummary('/d/a', { title: 'About Ada', topics: ['History', 'Computing'] })
    await graph.setSummary('/d/b', { title: 'More Ada', topics: ['computing'] })
    expect(await file('/d/a')).toMatchObject({ title: 'About Ada', topics: ['Computing', 'History'] })
    expect(await file('/d/b')).toMatchObject({ title: 'More Ada', topics: ['Computing'] })
    expect(await graph.listTopics()).toEqual(['Computing', 'History'])
  })

  test.each([
    ['removal', () => graph.removeDocuments(['/d/a'])],
    ['a new version', () => graph.replaceDocument(doc('/d/a', 'h2'), [])],
    ['a failure', () => graph.markFailed(doc('/d/a'), 'broken')],
  ])('drops the title and the unused topics of a file after %s', async (_name, change) => {
    await addTwo()
    await graph.setSummary('/d/a', { title: 'About Ada', topics: ['History', 'Computing'] })
    await graph.setSummary('/d/b', { title: 'More Ada', topics: ['Computing'] })
    await change()
    expect((await file('/d/a'))?.title).toBeUndefined()
    expect(await graph.listTopics()).toEqual(['Computing'])
  })

  test('gives the start of the stored text of a file', async () => {
    await graph.replaceDocument(doc('/d/a'), [
      { chunk: { id: 'a-1', position: 1, text: 'second' }, extraction: extraction([]) },
      { chunk: { id: 'a-0', position: 0, text: 'first' }, extraction: extraction([]) },
    ])
    expect(await graph.textStart('/d/a', 100)).toBe('first\nsecond')
    expect(await graph.textStart('/d/a', 7)).toBe('first\ns')
  })

  const queued = (path: string, hash = 'h1') => ({ path, directory: '/d', hash })

  test('keeps the import queue in order, with each file one time', async () => {
    expect(await graph.enqueue([queued('/d/z'), queued('/d/a')])).toBe(2)
    await graph.changeStarts('/d/z', 1)
    expect(await graph.enqueue([queued('/d/z'), queued('/d/m')])).toBe(1)
    expect(await graph.countPending()).toBe(3)
    expect(await graph.nextPending()).toEqual({ ...queued('/d/z'), starts: 1 })
    // A new version of the file starts again from zero.
    await graph.enqueue([queued('/d/z', 'h2')])
    expect(await graph.nextPending()).toEqual({ ...queued('/d/z', 'h2'), starts: 0 })
    // The old version does not remove the new one.
    await graph.dequeue('/d/z', 'h1')
    expect(await graph.countPending()).toBe(3)
    await graph.dequeue('/d/z', 'h2')
    expect((await graph.nextPending())!.path).toBe('/d/a')
    await graph.removeDocuments(['/d/a', '/d/m'])
    expect(await graph.nextPending()).toBeUndefined()
  })

  test('gives only the data of the files in the scope', async () => {
    await addTwo()
    const only = ['/d/b']
    const [ada] = await graph.searchEntities('ada', 10, only)
    expect(ada!.descriptions.map(d => d.chunkId)).toEqual(['b-0'])
    expect(await graph.searchEntities('carl', 10, only)).toEqual([])
    // The relationship between Ada and Babbage comes from a.
    expect(await graph.getRelationships('ada', 10, only)).toEqual([])
    expect(await graph.getRelationships('ada', 10, ['/d/a'])).toHaveLength(1)
    expect((await graph.searchChunks('Babbage', 5, only)).map(c => c.id)).toEqual(['b-0'])
    expect((await graph.readChunks(['a-0', 'b-0'], only)).map(c => c.id)).toEqual(['b-0'])
  })

  // The limit must apply after the scope, or files outside it can hide the matches.
  test('finds a match in the scope when other files have better matches', async () => {
    for (const n of [1, 2, 3]) {
      await graph.replaceDocument(doc(`/d/${n}`), [{ chunk: chunk(`${n}-0`, 'engine engine engine'), extraction: extraction([`Engine ${n}`]) }])
    }
    await graph.replaceDocument(doc('/d/z'), [{ chunk: chunk('z-0', 'a long passage that names the engine one time only'), extraction: extraction(['The other Engine of z']) }])
    expect((await graph.searchChunks('engine', 1, ['/d/z'])).map(c => c.id)).toEqual(['z-0'])
    expect((await graph.searchEntities('engine', 1, ['/d/z'])).map(e => e.name)).toEqual(['The other Engine of z'])
  })

  test('returns relationships, chunk hits and chunk text', async () => {
    await addTwo()
    expect(await graph.getRelationships('ada', 10)).toEqual([{ source: 'Ada', type: 'knows', target: 'Babbage', description: 'd', chunkId: 'a-0' }])
    expect((await graph.searchChunks('again', 5)).map(c => [c.id, c.path])).toEqual([['b-0', '/d/b']])
    expect(await graph.readChunks(['a-0', 'nope'])).toEqual([{ id: 'a-0', path: '/d/a', text: 'Ada met Babbage' }])
  })

  test.each(['C++', 'a/b', '"x', 'AND', 'NOT ada', '', '   ', '()'])('search accepts %j', async (q) => {
    await addTwo()
    await expect(graph.searchEntities(q, 10)).resolves.toBeInstanceOf(Array)
    await expect(graph.searchChunks(q, 5)).resolves.toBeInstanceOf(Array)
  })
})
