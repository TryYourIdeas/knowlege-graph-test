<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { FileEntry } from '../../shared/types'

const props = defineProps<{ files: FileEntry[]; busy: boolean; remove: (paths: string[]) => Promise<boolean> }>()
const emit = defineEmits<{ removed: [] }>()
/** The page also uses the selection, to limit the chat. */
const selected = defineModel<string[]>('selected', { default: () => [] })

watch(() => props.files, (files) => {
  const paths = new Set(files.map(f => f.path))
  selected.value = selected.value.filter(p => paths.has(p))
})

const all = computed({
  get: () => props.files.length > 0 && selected.value.length === props.files.length,
  set: (checked: boolean) => { selected.value = checked ? props.files.map(f => f.path) : [] },
})

const name = (file: FileEntry) =>
  file.path.startsWith(`${file.directory}/`) ? file.path.slice(file.directory.length + 1) : file.path
const title = (file: FileEntry) => file.title ?? name(file)
const link = (file: FileEntry) => `/api/files/content?path=${encodeURIComponent(file.path)}`

/** The panel with the other data of one file. */
const panel = ref<{ path: string; position: Record<string, string> }>()
const PANEL_HEIGHT = 180

function showPanel(file: FileEntry, event: Event) {
  const anchor = (event.currentTarget as HTMLElement).getBoundingClientRect()
  // The table scrolls and cuts its content, so the panel has a position in the window.
  const above = anchor.bottom + PANEL_HEIGHT > window.innerHeight
  panel.value = {
    path: file.path,
    position: { left: `${anchor.left}px`, ...(above ? { bottom: `${window.innerHeight - anchor.top}px` } : { top: `${anchor.bottom}px` }) },
  }
}
const hidePanel = () => { panel.value = undefined }

async function removeSelected() {
  const paths = [...selected.value]
  if (!window.confirm(`Remove ${paths.length} file(s) from the graph? The files on disk do not change.`)) return
  if (await props.remove(paths)) {
    selected.value = []
    emit('removed')
  }
}
</script>

<template>
  <div class="file-index">
    <div class="table">
      <table>
        <caption class="visually-hidden">Indexed files</caption>
        <thead>
          <tr>
            <th><input v-model="all" type="checkbox" aria-label="Select all files" :disabled="!files.length"></th>
            <th scope="col">Title</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(file, i) in files" :key="file.path">
            <td><input v-model="selected" type="checkbox" :value="file.path" :aria-label="`Select ${title(file)}`"></td>
            <td>
              <div @mouseenter="showPanel(file, $event)" @mouseleave="hidePanel" @keydown.esc="hidePanel">
                <a
                  :href="link(file)" target="_blank" rel="noopener" :aria-describedby="panel?.path === file.path ? `details-${i}` : undefined"
                  @focus="showPanel(file, $event)" @blur="hidePanel"
                >{{ title(file) }}</a>
                <div v-if="panel?.path === file.path" :id="`details-${i}`" role="tooltip" class="details" :style="panel.position">
                  <div><b>File:</b> <span>{{ name(file) }}</span></div>
                  <div><b>Folder:</b> <span>{{ file.directory }}</span></div>
                  <div><b>Topics:</b> <span>{{ file.topics.join(', ') || 'none' }}</span></div>
                  <div><b>Added:</b> <span>{{ new Date(file.addedAt).toLocaleString() }}</span></div>
                  <div v-if="file.error" class="error"><b>Error:</b> <span>{{ file.error }}</span></div>
                </div>
              </div>
            </td>
            <td><span class="badge" :class="file.status">{{ file.status }}</span></td>
          </tr>
        </tbody>
      </table>
      <p v-if="!files.length" class="muted">No files. Add a folder.</p>
    </div>
    <div class="actions">
      <button type="button" class="danger" :disabled="busy || !selected.length" @click="removeSelected">Remove selected</button>
      <span class="muted">{{ selected.length }} selected</span>
    </div>
  </div>
</template>
