import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ReportStore } from '#core/domain/ports'

export function createReportStore(dir: string): ReportStore {
  const write = async (name: string, text: string) => {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, name), text)
  }
  return {
    lastRun: () => readFile(join(dir, '.last-run'), 'utf8').then(text => text.trim(), (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined
      throw error
    }),
    setLastRun: time => write('.last-run', `${time}\n`),
    write,
  }
}
