<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { FileEntry } from '../../shared/types'

const props = defineProps<{ files: FileEntry[]; busy: boolean; remove: (paths: string[]) => Promise<boolean> }>()
const emit = defineEmits<{ removed: [] }>()
const selected = ref<string[]>([])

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
            <th scope="col">File</th>
            <th scope="col">Folder</th>
            <th scope="col">Added</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="file in files" :key="file.path">
            <td><input v-model="selected" type="checkbox" :value="file.path" :aria-label="`Select ${name(file)}`"></td>
            <td>
              {{ name(file) }}
              <div v-if="file.error" class="error">{{ file.error }}</div>
            </td>
            <td>{{ file.directory }}</td>
            <td>{{ new Date(file.addedAt).toLocaleString() }}</td>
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
