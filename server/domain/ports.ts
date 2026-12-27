import type Anthropic from '@anthropic-ai/sdk'
import type { FileEntry } from '../../shared/types'

export const ENTITY_TYPES = ['Person', 'Organization', 'Place', 'Product', 'Concept', 'Event', 'Technology', 'Other'] as const
export type EntityType = typeof ENTITY_TYPES[number]

export interface Chunk { id: string; position: number; page?: number; text: string }

export interface Extraction {
  entities: { name: string; type: EntityType; description: string }[]
  relationships: { source: string; target: string; type: string; description: string }[]
}

export interface DocumentRef { path: string; directory: string; addedAt: string }

export interface Summary { title: string; topics: string[] }

export interface GraphRepository {
  init(): Promise<void>
  listFiles(): Promise<(FileEntry & { hash: string })[]>
  replaceDocument(doc: DocumentRef & { hash: string }, chunks: { chunk: Chunk; extraction: Extraction }[]): Promise<void>
  markFailed(doc: DocumentRef, error: string): Promise<void>
  removeDocuments(paths: string[]): Promise<void>
  setSummary(path: string, summary: Summary): Promise<void>
  /** All topics of all files. */
  listTopics(): Promise<string[]>
  /** The first characters of the stored text of a file. */
  textStart(path: string, length: number): Promise<string>
  searchEntities(q: string, limit: number): Promise<{ name: string; type: string; descriptions: { text: string; chunkId: string }[] }[]>
  getRelationships(entity: string, limit: number): Promise<{ source: string; type: string; target: string; description: string; chunkId: string }[]>
  searchChunks(q: string, limit: number): Promise<{ id: string; path: string; snippet: string }[]>
  readChunks(ids: string[]): Promise<{ id: string; path: string; page?: number; text: string }[]>
}

export interface LlmClient {
  create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>
  stream(params: Anthropic.MessageCreateParamsNonStreaming, onText: (delta: string) => void): Promise<Anthropic.Message>
}

/** Records what the application does. `work` gets a function that sets the result of the span. */
export interface Tracer {
  span<T>(kind: 'span' | 'tool', name: string, input: unknown, work: (output: (value: unknown) => void) => Promise<T>): Promise<T>
}

export const noTracer: Tracer = { span: (_kind, _name, _input, work) => work(() => {}) }

export interface FileSource {
  /** Returns canonical paths. Rejects if it cannot read a part of the directory. */
  scan(directory: string, subfolders?: boolean): Promise<{ directory: string; files: { path: string; hash: string }[] }>
  read(path: string): Promise<{ text: string; page?: number }[]>
  original(path: string): Promise<Buffer>
}
