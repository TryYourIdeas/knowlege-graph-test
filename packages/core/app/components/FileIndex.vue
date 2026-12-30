<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { FileEntry } from '../../shared/types'

/** Without `remove`, the list has no removal button. */
const props = defineProps<{ files: FileEntry[]; busy?: boolean; remove?: (paths: string[]) => Promise<boolean> }>()
const emit = defineEmits<{ removed: [] }>()
/** The page also uses the selection, to limit the chat. */
const selected = defineModel<string[]>('selected', { default: () => [] })

watch(() => props.files, (files) => {
  const paths = new Set(files.map(f => f.path))
  selected.value = selected.value.filter(p => paths.has(p))
})

const name = (file: FileEntry) =>
  file.path.startsWith(`${file.directory}/`) ? file.path.slice(file.directory.length + 1) : file.path
const title = (file: FileEntry) => file.title ?? name(file)

const filter = ref('')
const shown = computed(() => {
  const text = filter.value.trim().toLowerCase()
  return props.files.filter(file => [title(file), ...file.topics].some(value => value.toLowerCase().includes(text)))
})
const hidden = computed(() => selected.value.filter(path => !shown.value.some(f => f.path === path)).length)

/** The check box of the header changes only the files that the filter shows. */
const all = computed({
  get: () => shown.value.length > 0 && shown.value.every(f => selected.value.includes(f.path)),
  set: (checked: boolean) => {
    const paths = shown.value.map(f => f.path)
    const others = selected.value.filter(path => !paths.includes(path))
    selected.value = checked ? [...others, ...paths] : others
  },
})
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
  const warning = hidden.value ? ` ${hidden.value} of them ${hidden.value === 1 ? 'is' : 'are'} hidden by the filter.` : ''
  if (!window.confirm(`Remove ${paths.length} file(s) from the graph?${warning} The files on disk do not change.`)) return
  if (await props.remove!(paths)) {
    selected.value = []
    emit('removed')
  }
}
</script>

<template>
  <div class="file-index">
    <div class="filter">
      <input v-model="filter" type="search" aria-label="Filter by title or topic" placeholder="Filter by title or topic" autocomplete="off">
    </div>
    <div class="table">
      <table>
        <caption class="visually-hidden">Indexed files</caption>
        <thead>
          <tr>
            <th><input v-model="all" type="checkbox" aria-label="Select all files" :disabled="!shown.length"></th>
            <th scope="col">Title</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(file, i) in shown" :key="file.path">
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
      <p v-if="!files.length" class="muted">No files. {{ remove ? 'Add a folder.' : 'Add them in the importer.' }}</p>
      <p v-else-if="!shown.length" class="muted">No file matches the filter.</p>
    </div>
    <div class="actions">
      <button v-if="remove" type="button" class="danger" :disabled="busy || !selected.length" @click="removeSelected">Remove selected</button>
      <span class="muted">{{ selected.length }} selected{{ hidden ? ` (${hidden} hidden by the filter)` : '' }}</span>
    </div>
  </div>
</template>
