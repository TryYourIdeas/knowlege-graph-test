import { ref } from 'vue'
import type { FileEntry, JobState } from '#core/shared/types'
import { request } from '#core/app/composables/request'

export function useFiles() {
  const files = ref<FileEntry[]>([])
  const job = ref<JobState>({ running: false, total: 0, done: 0, failed: [], revision: 0 })
  const error = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined

  async function attempt(work: () => Promise<void>): Promise<boolean> {
    try {
      await work()
      return true
    } catch (e) {
      error.value = (e as Error).message
      return false
    }
  }

  /** Reads the job and the files. It reads again each second while a job runs. */
  async function refresh() {
    clearTimeout(timer)
    await attempt(async () => {
      job.value = await (await request('/api/ingestion')).json()
      files.value = await (await request('/api/files')).json()
    })
    if (job.value.running) timer = setTimeout(refresh, 1000)
  }

  async function addDirectory(directory: string, subfolders = true) {
    error.value = ''
    await attempt(async () => { await request('/api/folders', { directory, subfolders }) })
    await refresh()
  }

  async function removeFiles(paths: string[]): Promise<boolean> {
    error.value = ''
    const removed = await attempt(async () => { await request('/api/files/remove', { paths }) })
    await refresh()
    return removed
  }

  return { files, job, error, refresh, addDirectory, removeFiles }
}
