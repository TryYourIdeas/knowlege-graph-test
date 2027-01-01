export interface FileEntry {
  path: string
  directory: string
  status: 'indexed' | 'failed'
  error?: string
  addedAt: string
  title?: string
  topics: string[]
}

/** What the job does now with one file. */
export interface CurrentTask {
  path: string
  step: 'waiting' | 'reading' | 'extracting' | 'saving' | 'describing'
  passages?: { done: number; total: number }
}

export interface JobState {
  running: boolean
  directory?: string
  total: number
  done: number
  current?: CurrentTask
  failed: { path: string; error: string }[]
  error?: string
  /** Increases when content leaves the graph. The page then clears the chat. */
  revision: number
}

export const idleJob = (revision = 0): JobState => ({ running: false, total: 0, done: 0, failed: [], revision })

export interface Source { n: number; chunkId: string; path: string; page?: number; text: string }

export interface ChatMessage { role: 'user' | 'assistant'; content: string }

export type ChatEvent =
  | { type: 'text'; delta: string }
  /** The page discards the text that it showed before this event. */
  | { type: 'tool'; name: string; input: unknown }
  | { type: 'done'; answer: string; sources: Source[]; grounded: boolean }
  | { type: 'error'; message: string }
