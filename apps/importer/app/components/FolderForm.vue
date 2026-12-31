<script setup lang="ts">
import { computed, ref } from 'vue'
import type { JobState } from '#core/shared/types'

const props = defineProps<{ job: JobState; error?: string }>()
const emit = defineEmits<{ add: [directory: string, subfolders: boolean] }>()
const directory = ref('')
const subfolders = ref(true)

const progress = computed(() => props.job.total
  ? `Processing ${Math.min(props.job.done + 1, props.job.total)} of ${props.job.total} files`
  : 'Reading the folder')

const percent = computed(() => props.job.total ? `${Math.floor((props.job.done / props.job.total) * 100)}%` : '')

const STEPS = { waiting: 'waiting before the import', reading: 'reading the file', extracting: 'extracting the graph', saving: 'saving to the graph', describing: 'writing the title and topics' }
const task = computed(() => {
  const current = props.job.current
  if (!current) return ''
  const passages = current.passages ? `, ${current.passages.done} of ${current.passages.total} passages` : ''
  return `${fileName(current.path)}: ${STEPS[current.step]}${passages}`
})
const fileName = (path: string) => path.split('/').pop()

function submit() {
  if (directory.value.trim()) emit('add', directory.value.trim(), subfolders.value)
}
</script>

<template>
  <div class="folder-form">
    <div class="card">
      <form @submit.prevent="submit">
        <label for="folder">Folder path</label>
        <div class="row">
          <input id="folder" v-model="directory" type="text" placeholder="/home/me/documents" autocomplete="off">
          <button type="submit" class="primary">Add folder</button>
        </div>
        <label class="option"><input v-model="subfolders" type="checkbox"> Include subfolders</label>
      </form>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
    </div>
    <div v-if="job.running || job.error || job.failed.length" class="card">
      <p v-if="job.error" role="alert" class="error">{{ job.error }}</p>
      <template v-if="job.running">
        <p class="progress-head">
          <span id="progress-text">{{ progress }}</span>
          <!-- The progress bar already tells a screen reader the value. -->
          <span class="muted" aria-hidden="true">{{ percent }}</span>
        </p>
        <progress aria-labelledby="progress-text" :max="job.total || undefined" :value="job.total ? job.done : undefined" />
        <p v-if="task" class="muted task">{{ task }}</p>
      </template>
      <ul v-if="job.failed.length" class="error">
        <li v-for="(file, i) in job.failed" :key="i">{{ fileName(file.path) }}: {{ file.error }}</li>
      </ul>
    </div>
  </div>
</template>
