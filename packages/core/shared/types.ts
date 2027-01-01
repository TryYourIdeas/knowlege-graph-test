export interface FileEntry {
  path: string
  directory: string
  status: 'indexed' | 'failed'
  error?: string
  addedAt: string
  title?: string
  topics: string[]
}
