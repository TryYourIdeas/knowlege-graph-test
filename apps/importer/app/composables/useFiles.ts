import { ref } from 'vue'
import type { FileEntry } from '#core/shared/types'
import { idleJob } from '../../shared/types'
import { request, requestJson } from '#core/app/composables/request'

export function useFiles() {
  const files = ref<FileEntry[]>([])
  const job = ref(idleJob())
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
      job.value = await requestJson('/api/ingestion')
      files.value = await requestJson('/api/files')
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
