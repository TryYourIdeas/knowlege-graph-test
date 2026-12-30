import neo4j, { Neo4jError, type ManagedTransaction } from 'neo4j-driver'
import type { GraphRepository, PendingFile } from '../domain/ports'
import { normalizeName } from '../domain/text'
import type { Config } from './config'
import { reportOutages } from './unavailable'

const SCHEMA = [
  'CREATE CONSTRAINT pending_path IF NOT EXISTS FOR (p:Pending) REQUIRE p.path IS UNIQUE',
  'CREATE CONSTRAINT document_path IF NOT EXISTS FOR (d:Document) REQUIRE d.path IS UNIQUE',
  'CREATE CONSTRAINT chunk_id IF NOT EXISTS FOR (c:Chunk) REQUIRE c.id IS UNIQUE',
  'CREATE CONSTRAINT entity_key IF NOT EXISTS FOR (e:Entity) REQUIRE (e.normalizedName, e.type) IS UNIQUE',
  'CREATE CONSTRAINT topic_name IF NOT EXISTS FOR (t:Topic) REQUIRE t.normalizedName IS UNIQUE',
  'CREATE FULLTEXT INDEX entity_name IF NOT EXISTS FOR (e:Entity) ON EACH [e.name]',
  'CREATE FULLTEXT INDEX chunk_text IF NOT EXISTS FOR (c:Chunk) ON EACH [c.text]',
]

const isOutage = (error: unknown) =>
  error instanceof Neo4jError && (error.code === 'ServiceUnavailable' || error.code === 'SessionExpired')

/** Quotes each word, so that no character or operator of the Lucene syntax has an effect. */
function luceneQuery(q: string): string {
  return (q.match(/[\p{L}\p{N}]+/gu) ?? []).map(word => `"${word}"`).join(' ')
}

/** Removes the title and the topics of the documents. A topic without a file goes away. */
async function removeSummary(tx: ManagedTransaction, paths: string[]) {
  await tx.run('MATCH (d:Document) WHERE d.path IN $paths SET d.title = null', { paths })
  await tx.run('MATCH (d:Document)-[r:HAS_TOPIC]->(:Topic) WHERE d.path IN $paths DELETE r', { paths })
  await tx.run('MATCH (t:Topic) WHERE NOT (:Document)-[:HAS_TOPIC]->(t) DELETE t')
}

/** Removes the summary and the chunks of the documents, the relationships from those chunks and entities without a mention. */
async function removeContent(tx: ManagedTransaction, paths: string[]) {
  await removeSummary(tx, paths)
  const result = await tx.run(
    'MATCH (d:Document)-[:HAS_CHUNK]->(c:Chunk) WHERE d.path IN $paths RETURN c.id AS id', { paths })
  const ids = result.records.map(r => r.get('id'))
  if (!ids.length) return
  const mentioned = await tx.run(
    'MATCH (c:Chunk)-[:MENTIONS]->(e:Entity) WHERE c.id IN $ids RETURN DISTINCT elementId(e) AS id', { ids })
  await tx.run('MATCH (:Entity)-[r:RELATES_TO]->(:Entity) WHERE r.chunkId IN $ids DELETE r', { ids })
  await tx.run('MATCH (c:Chunk) WHERE c.id IN $ids DETACH DELETE c', { ids })
  await tx.run(
    'MATCH (e:Entity) WHERE elementId(e) IN $entities AND NOT (:Chunk)-[:MENTIONS]->(e) DETACH DELETE e',
    { entities: mentioned.records.map(r => r.get('id')) })
}

export function createNeo4jGraph(cfg: Config['neo4j']): GraphRepository & { close(): Promise<void> } {
  const driver = neo4j.driver(cfg.uri, neo4j.auth.basic(cfg.user, cfg.password), { disableLosslessIntegers: true })

  async function query<T>(cypher: string, params: Record<string, unknown> = {}): Promise<T[]> {
    const { records } = await driver.executeQuery(cypher, params)
    return records.map(r => r.toObject() as T)
  }

  const count = async () => (await query<{ n: number }>('MATCH (p:Pending) RETURN count(p) AS n'))[0]!.n

  async function write(work: (tx: ManagedTransaction) => Promise<unknown>) {
    const session = driver.session()
    try {
      await session.executeWrite(work)
    } finally {
      await session.close()
    }
  }

  return reportOutages({
    close: () => driver.close(),

    async init() {
      for (const statement of SCHEMA) await query(statement)
      await query('CALL db.awaitIndexes(60)')
    },

    async listFiles() {
      const rows = await query<{ path: string; directory: string; status: 'indexed' | 'failed'; error: string | null; addedAt: string; hash: string; title: string | null; topics: string[] }>(
        `MATCH (d:Document)
         OPTIONAL MATCH (d)-[:HAS_TOPIC]->(t:Topic)
         WITH d, t ORDER BY t.name
         RETURN d.path AS path, d.directory AS directory, d.status AS status, d.error AS error,
           d.addedAt AS addedAt, d.hash AS hash, d.title AS title, collect(t.name) AS topics ORDER BY path`)
      return rows.map(({ error, title, ...row }) => ({ ...row, ...(error && { error }), ...(title && { title }) }))
    },

    async enqueue(files: Omit<PendingFile, 'starts'>[]) {
      const before = await count()
      await query(
        `OPTIONAL MATCH (last:Pending)
         WITH coalesce(max(last.position), -1) + 1 AS base
         UNWIND range(0, size($files) - 1) AS i
         WITH base + i AS position, $files[i] AS file
         MERGE (p:Pending {path: file.path})
           ON CREATE SET p.position = position, p.starts = 0
         SET p.starts = CASE WHEN p.hash = file.hash THEN p.starts ELSE 0 END,
           p.hash = file.hash, p.directory = file.directory`,
        { files })
      return await count() - before
    },

    async nextPending() {
      const [next] = await query<PendingFile>(
        `MATCH (p:Pending) RETURN p.path AS path, p.directory AS directory, p.hash AS hash, p.starts AS starts
         ORDER BY p.position LIMIT 1`)
      return next
    },

    countPending: () => count(),

    async changeStarts(path: string, by: number) {
      await query('MATCH (p:Pending {path: $path}) SET p.starts = p.starts + $by', { path, by: neo4j.int(by) })
    },

    async dequeue(path: string, hash: string) {
      await query('MATCH (p:Pending {path: $path, hash: $hash}) DELETE p', { path, hash })
    },

    async setSummary(path, { title, topics }) {
      await write(async (tx) => {
        await removeSummary(tx, [path])
        await tx.run('MATCH (d:Document {path: $path}) SET d.title = $title', { path, title })
        await tx.run(
          `MATCH (d:Document {path: $path})
           UNWIND $topics AS item
           MERGE (t:Topic {normalizedName: item.key}) ON CREATE SET t.name = item.name
           MERGE (d)-[:HAS_TOPIC]->(t)`,
          { path, topics: topics.map(name => ({ name, key: normalizeName(name) })) })
      })
    },

    async listTopics() {
      return (await query<{ name: string }>('MATCH (t:Topic) RETURN t.name AS name ORDER BY name')).map(t => t.name)
    },

    async textStart(path, length) {
      const rows = await query<{ text: string }>(
        'MATCH (:Document {path: $path})-[:HAS_CHUNK]->(c:Chunk) RETURN c.text AS text ORDER BY c.position LIMIT $limit',
        { path, limit: neo4j.int(10) })
      return rows.map(r => r.text).join('\n').slice(0, length)
    },

    async replaceDocument(doc, chunks) {
      await write(async (tx) => {
        await removeContent(tx, [doc.path])
        await tx.run(
          `MERGE (d:Document {path: $path})
           SET d.directory = $directory, d.hash = $hash, d.addedAt = $addedAt, d.status = 'indexed', d.error = null`,
          { ...doc })
        for (const { chunk, extraction } of chunks) {
          await tx.run(
            `MATCH (d:Document {path: $path})
             CREATE (d)-[:HAS_CHUNK]->(:Chunk {id: $id, position: $position, text: $text, page: $page})`,
            { path: doc.path, id: chunk.id, position: neo4j.int(chunk.position), text: chunk.text, page: chunk.page == null ? null : neo4j.int(chunk.page) })
          // A name can have more than one type in one passage. Relationships use the first.
          const keys = new Map<string, string>()
          const entities = extraction.entities.map((e) => {
            const key = normalizeName(e.name)
            if (!keys.has(key)) keys.set(key, e.type)
            return { ...e, key }
          })
          await tx.run(
            `MATCH (c:Chunk {id: $id})
             UNWIND $entities AS item
             MERGE (e:Entity {normalizedName: item.key, type: item.type}) ON CREATE SET e.name = item.name
             MERGE (c)-[m:MENTIONS]->(e) SET m.description = item.description`,
            { id: chunk.id, entities })
          const relationships = extraction.relationships.map((r) => {
            const source = normalizeName(r.source)
            const target = normalizeName(r.target)
            return { source, sourceType: keys.get(source)!, target, targetType: keys.get(target)!, type: r.type, description: r.description }
          })
          await tx.run(
            `UNWIND $relationships AS item
             MATCH (s:Entity {normalizedName: item.source, type: item.sourceType})
             MATCH (t:Entity {normalizedName: item.target, type: item.targetType})
             MERGE (s)-[r:RELATES_TO {type: item.type, chunkId: $id}]->(t) SET r.description = item.description`,
            { id: chunk.id, relationships })
        }
      })
    },

    async markFailed(doc, error) {
      // The file changed, so its old content must not supply answers.
      await write(async (tx) => {
        await removeContent(tx, [doc.path])
        await tx.run(
          `MERGE (d:Document {path: $path})
           SET d.directory = $directory, d.hash = '', d.addedAt = $addedAt, d.status = 'failed', d.error = $error`,
          { ...doc, error })
      })
    },

    async removeDocuments(paths) {
      await write(async (tx) => {
        await removeContent(tx, paths)
        await tx.run('MATCH (d:Document) WHERE d.path IN $paths DETACH DELETE d', { paths })
        await tx.run('MATCH (p:Pending) WHERE p.path IN $paths DELETE p', { paths })
      })
    },

    // In each query, the scope applies before the limit.
    async searchEntities(q, limit, paths) {
      const search = luceneQuery(q)
      if (!search) return []
      return query(
        `CALL db.index.fulltext.queryNodes('entity_name', $search) YIELD node AS e, score
         MATCH (d:Document)-[:HAS_CHUNK]->(c:Chunk)-[m:MENTIONS]->(e)
         WHERE $paths IS NULL OR d.path IN $paths
         WITH e, score, collect({text: m.description, chunkId: c.id})[..5] AS descriptions
         ORDER BY score DESC LIMIT $limit
         RETURN e.name AS name, e.type AS type, descriptions`,
        { search, limit: neo4j.int(limit), paths: paths ?? null })
    },

    async getRelationships(entity, limit, paths) {
      return query(
        `MATCH (s:Entity)-[r:RELATES_TO]->(t:Entity)
         WHERE (s.normalizedName = $name OR t.normalizedName = $name)
           AND ($paths IS NULL OR EXISTS {
             MATCH (d:Document)-[:HAS_CHUNK]->(c:Chunk {id: r.chunkId}) WHERE d.path IN $paths })
         RETURN s.name AS source, r.type AS type, t.name AS target, r.description AS description, r.chunkId AS chunkId
         LIMIT $limit`,
        { name: normalizeName(entity), limit: neo4j.int(limit), paths: paths ?? null })
    },

    async searchChunks(q, limit, paths) {
      const search = luceneQuery(q)
      if (!search) return []
      return query(
        `CALL db.index.fulltext.queryNodes('chunk_text', $search) YIELD node AS c, score
         MATCH (d:Document)-[:HAS_CHUNK]->(c)
         WHERE $paths IS NULL OR d.path IN $paths
         RETURN c.id AS id, d.path AS path, left(c.text, 300) AS snippet ORDER BY score DESC LIMIT $limit`,
        { search, limit: neo4j.int(limit), paths: paths ?? null })
    },

    async readChunks(ids, paths) {
      const rows = await query<{ id: string; path: string; page: number | null; text: string }>(
        `MATCH (d:Document)-[:HAS_CHUNK]->(c:Chunk) WHERE c.id IN $ids AND ($paths IS NULL OR d.path IN $paths)
         RETURN c.id AS id, d.path AS path, c.page AS page, c.text AS text`,
        { ids, paths: paths ?? null })
      return rows.map(({ page, ...row }) => (page == null ? row : { ...row, page }))
    },
  } satisfies GraphRepository & { close(): Promise<void> }, isOutage)
}
