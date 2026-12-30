import type Anthropic from '@anthropic-ai/sdk'
import type { FileEntry } from '../shared/types'

export const ENTITY_TYPES = ['Person', 'Organization', 'Place', 'Product', 'Concept', 'Event', 'Technology', 'Other'] as const
export type EntityType = typeof ENTITY_TYPES[number]

export interface Chunk { id: string; position: number; page?: number; text: string }

export interface Extraction {
  entities: { name: string; type: EntityType; description: string }[]
  relationships: { source: string; target: string; type: string; description: string }[]
}

export interface DocumentRef { path: string; directory: string; addedAt: string }

/** The model endpoint or the database does not respond. The work can succeed later. */
export class Unavailable extends Error {}

/** A file that waits for its import. `starts` counts the imports that did not complete. */
export interface PendingFile { path: string; directory: string; hash: string; starts: number }

export interface Summary { title: string; topics: string[] }

export interface GraphRepository {
  init(): Promise<void>
  listFiles(): Promise<(FileEntry & { hash: string })[]>
  replaceDocument(doc: DocumentRef & { hash: string }, chunks: { chunk: Chunk; extraction: Extraction }[]): Promise<void>
  markFailed(doc: DocumentRef, error: string): Promise<void>
  removeDocuments(paths: string[]): Promise<void>
  /** Adds files to the end of the queue. Returns the number of files that were not in it. */
  enqueue(files: Omit<PendingFile, 'starts'>[]): Promise<number>
  nextPending(): Promise<PendingFile | undefined>
  countPending(): Promise<number>
  changeStarts(path: string, by: number): Promise<void>
  /** Does nothing if the queue has a different version of the file. */
  dequeue(path: string, hash: string): Promise<void>
  setSummary(path: string, summary: Summary): Promise<void>
  /** All topics of all files. */
  listTopics(): Promise<string[]>
  /** The first characters of the stored text of a file. */
  textStart(path: string, length: number): Promise<string>
  /** The next four queries give only data of the files in `paths`. Without `paths`, they give all data. */
  searchEntities(q: string, limit: number, paths?: string[]): Promise<{ name: string; type: string; descriptions: { text: string; chunkId: string }[] }[]>
  getRelationships(entity: string, limit: number, paths?: string[]): Promise<{ source: string; type: string; target: string; description: string; chunkId: string }[]>
  searchChunks(q: string, limit: number, paths?: string[]): Promise<{ id: string; path: string; snippet: string }[]>
  readChunks(ids: string[], paths?: string[]): Promise<{ id: string; path: string; page?: number; text: string }[]>
}

export interface LlmClient {
  create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>
  stream(params: Anthropic.MessageCreateParamsNonStreaming, onText: (delta: string) => void): Promise<Anthropic.Message>
}

/** Records what the application does. `work` gets a function that sets the result of the span, and the reason if it failed. */
export interface Tracer {
  span<T>(kind: 'span' | 'tool', name: string, input: unknown, work: (output: (value: unknown, failure?: string) => void) => Promise<T>): Promise<T>
}

export const noTracer: Tracer = { span: (_kind, _name, _input, work) => work(() => {}) }

export interface Failure { time: string; name: string; reason: string; traceId: string }

export interface FailureSource {
  /** The failures that ended after `from` and not after `to`, the oldest first. */
  failures(from: Date, to: Date): Promise<Failure[]>
  trace(traceId: string): Promise<{ name: string; input?: string; output?: string; error?: string }[]>
}

export interface ReportStore {
  lastRun(): Promise<string | undefined>
  setLastRun(time: string): Promise<void>
  write(name: string, text: string): Promise<void>
}

export interface FileSource {
  /** Returns canonical paths. Rejects if it cannot read a part of the directory. */
  scan(directory: string, subfolders?: boolean): Promise<{ directory: string; files: { path: string; hash: string }[] }>
  read(path: string): Promise<{ text: string; page?: number }[]>
  /** The same value as the hash that `scan` gives. */
  hash(path: string): Promise<string>
}

/** A copy of each imported file, which the two applications can read. */
export interface OriginalStore {
  /** Copies the file at `path`. An absent file gives an error with the code ENOENT. */
  save(path: string): Promise<void>
  read(path: string): Promise<Buffer>
  has(path: string): Promise<boolean>
  remove(paths: string[]): Promise<void>
}
