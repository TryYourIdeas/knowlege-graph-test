<script setup lang="ts">
import { onMounted, ref } from 'vue'
import FileIndex from '#core/app/components/FileIndex.vue'
import { request } from '#core/app/composables/request'
import type { FileEntry } from '#core/shared/types'
import ChatPanel from './components/ChatPanel.vue'
import '#core/app/assets/main.css'

const files = ref<FileEntry[]>([])
const selected = ref<string[]>([])

useHead({ title: 'Knowledge graph chat', htmlAttrs: { lang: 'en' } })
onMounted(async () => { files.value = await (await request('/api/files')).json() })
</script>

<template>
  <div class="app">
    <header><h1>Knowledge graph chat</h1></header>
    <main>
      <section class="documents" aria-labelledby="documents-title">
        <h2 id="documents-title">Documents</h2>
        <FileIndex v-model:selected="selected" :files="files" />
      </section>
      <section class="conversation" aria-labelledby="chat-title">
        <h2 id="chat-title">Chat</h2>
        <ChatPanel :files="selected" />
      </section>
    </main>
  </div>
</template>
