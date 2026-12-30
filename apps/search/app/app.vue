<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useFiles } from './composables/useFiles'
import '#core/app/assets/main.css'

const { files, job, error, refresh, addDirectory, removeFiles } = useFiles()
const resetKey = ref(0)
const selected = ref<string[]>([])

// Old answers can contain facts that left the graph, also after a second add of a directory.
watch(() => job.value.revision, () => resetKey.value++)

useHead({ title: 'Knowledge graph chat', htmlAttrs: { lang: 'en' } })
onMounted(refresh)
</script>

<template>
  <div class="app">
    <header><h1>Knowledge graph chat</h1></header>
    <main>
      <section class="documents" aria-labelledby="documents-title">
        <h2 id="documents-title">Documents</h2>
        <FolderForm :job="job" :error="error" @add="addDirectory" />
        <FileIndex v-model:selected="selected" :files="files" :busy="job.running" :remove="removeFiles" @removed="resetKey++" />
      </section>
      <section class="conversation" aria-labelledby="chat-title">
        <h2 id="chat-title">Chat</h2>
        <ChatPanel :reset-key="resetKey" :files="selected" />
      </section>
    </main>
  </div>
</template>
