<script setup lang="ts">
import { computed, ref } from 'vue'
import type { JobState } from '../../shared/types'

const props = defineProps<{ job: JobState; error?: string }>()
const emit = defineEmits<{ add: [directory: string, subfolders: boolean] }>()
const directory = ref('')
const subfolders = ref(true)

const progress = computed(() => props.job.total
  ? `Processing ${Math.min(props.job.done + 1, props.job.total)} of ${props.job.total} files`
  : 'Reading the folder')

const STEPS = { reading: 'reading the file', extracting: 'extracting the graph', saving: 'saving to the graph', describing: 'writing the title and topics' }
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
    <form @submit.prevent="submit">
      <label for="folder">Folder path</label>
      <div class="row">
        <input id="folder" v-model="directory" type="text" placeholder="/home/me/documents" autocomplete="off">
        <button type="submit" class="primary" :disabled="job.running">Add folder</button>
      </div>
      <label class="option"><input v-model="subfolders" type="checkbox"> Include subfolders</label>
    </form>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="job.error" role="alert" class="error">{{ job.error }}</p>
    <div v-if="job.running">
      <p id="progress-text">{{ progress }}</p>
      <progress aria-labelledby="progress-text" :max="job.total || undefined" :value="job.total ? job.done : undefined" />
      <p v-if="task" class="muted task">{{ task }}</p>
    </div>
    <ul v-if="job.failed.length" class="error">
      <li v-for="(file, i) in job.failed" :key="i">{{ fileName(file.path) }}: {{ file.error }}</li>
    </ul>
  </div>
</template>
