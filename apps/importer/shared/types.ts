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
