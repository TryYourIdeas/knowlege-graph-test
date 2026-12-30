<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import FileIndex from '#core/app/components/FileIndex.vue'
import ChatPanel from './components/ChatPanel.vue'
import { useLibrary } from './composables/useLibrary'
import '#core/app/assets/main.css'

const { files, error, resetKey, start } = useLibrary()
const selected = ref<string[]>([])
let stop: (() => void) | undefined

useHead({ title: 'Knowledge graph chat', htmlAttrs: { lang: 'en' } })
onMounted(() => { stop = start() })
onUnmounted(() => stop?.())
</script>

<template>
  <div class="app">
    <header><h1>Knowledge graph chat</h1></header>
    <main>
      <section class="documents" aria-labelledby="documents-title">
        <h2 id="documents-title">Documents</h2>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <FileIndex v-model:selected="selected" :files="files" />
      </section>
      <section class="conversation" aria-labelledby="chat-title">
        <h2 id="chat-title">Chat</h2>
        <ChatPanel :reset-key="resetKey" :files="selected" />
      </section>
    </main>
  </div>
</template>
