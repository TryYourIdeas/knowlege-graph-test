export interface FileSource {
  /** Returns canonical paths. Rejects if it cannot read a part of the directory. */
  scan(directory: string, subfolders?: boolean): Promise<{ directory: string; files: { path: string; hash: string }[] }>
  read(path: string): Promise<{ text: string; page?: number }[]>
  /** The same value as the hash that `scan` gives. */
  hash(path: string): Promise<string>
}
