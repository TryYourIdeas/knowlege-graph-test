import { ref } from 'vue'
import { request } from '#core/app/composables/request'
import type { FileEntry } from '#core/shared/types'

const INTERVAL_MS = 10_000

/** A file left the graph, or its content is new. */
const changed = (before: FileEntry[], after: FileEntry[]) =>
  before.some(old => !after.some(file => file.path === old.path && file.addedAt === old.addedAt))

/** The file list of the search page. A different application changes the files. */
export function useLibrary() {
  const files = ref<FileEntry[]>([])
  const error = ref('')
  /** Old answers can contain facts that left the graph. A change of this value clears the chat. */
  const resetKey = ref(0)
  let reading: Promise<void> | undefined

  async function read() {
    try {
      const next: FileEntry[] = await (await request('/api/files')).json()
      if (changed(files.value, next)) resetKey.value++
      files.value = next
      error.value = ''
    } catch (e) {
      error.value = (e as Error).message
    }
  }

  /** One read at a time, so that an old answer cannot replace a new one. */
  const refresh = () => reading ??= read().finally(() => { reading = undefined })

  /** Reads now, then on an interval and when the window gets the focus. Returns a stop function. */
  function start() {
    void refresh()
    const timer = setInterval(refresh, INTERVAL_MS)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }

  return { files, error, resetKey, refresh, start }
}
