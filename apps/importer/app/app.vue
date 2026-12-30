<script setup lang="ts">
import { onMounted, ref } from 'vue'
import FileIndex from '#core/app/components/FileIndex.vue'
import FolderForm from './components/FolderForm.vue'
import { useFiles } from './composables/useFiles'
import '#core/app/assets/main.css'

const { files, job, error, refresh, addDirectory, removeFiles } = useFiles()
const selected = ref<string[]>([])

useHead({ title: 'Knowledge graph importer', htmlAttrs: { lang: 'en' } })
onMounted(refresh)
</script>

<template>
  <div class="app importer">
    <header><h1>Knowledge graph importer</h1></header>
    <main>
      <section class="documents" aria-labelledby="documents-title">
        <h2 id="documents-title">Documents</h2>
        <FolderForm :job="job" :error="error" @add="addDirectory" />
        <FileIndex v-model:selected="selected" :files="files" :busy="job.running" :remove="removeFiles" />
      </section>
    </main>
  </div>
</template>
