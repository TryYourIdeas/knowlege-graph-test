<script setup lang="ts">
import { ref, watch } from 'vue'
import { useChat } from '../composables/useChat'

/** A change of this value clears the conversation. */
const props = defineProps<{ resetKey?: number; files?: string[] }>()
const { turns, pending, send, clear } = useChat()
const question = ref('')

watch(() => props.resetKey, clear)

function submit() {
  const text = question.value.trim()
  if (!text || pending.value) return
  question.value = ''
  send(text, props.files)
}

const noun = (count: number) => (count === 1 ? 'file' : 'files')
const scope = (files: string[]) => (files.length ? `${files.length} ${noun(files.length)}` : 'All files')
</script>

<template>
  <div class="chat">
    <div class="turns" aria-live="polite">
      <article v-for="(turn, i) in turns" :key="i">
        <div class="question">
          <h3>Query <span class="scope">{{ scope(turn.files) }}</span></h3>
          <p>{{ turn.question }}</p>
        </div>
        <ul v-if="turn.steps.length" class="steps muted">
          <li v-for="(step, j) in turn.steps" :key="j">{{ step }}</li>
        </ul>
        <div v-if="turn.answer || turn.done" class="answer">
          <h3>Response</h3>
          <span v-if="turn.done && !turn.grounded" class="badge ungrounded">not grounded</span>
          <p class="text">{{ turn.answer }}</p>
          <template v-if="turn.sources.length">
            <h4>Sources</h4>
            <details v-for="source in turn.sources" :key="source.chunkId">
              <summary>[{{ source.n }}] <span>{{ source.path }}{{ source.page ? `, page ${source.page}` : '' }}</span></summary>
              <p class="text">{{ source.text }}</p>
            </details>
          </template>
        </div>
        <p v-if="turn.error" role="alert" class="error">{{ turn.error }}</p>
        <p v-else-if="!turn.done" class="muted">Working…</p>
      </article>
    </div>
    <p v-if="files?.length" class="limit" role="status">
      The chat is limited to {{ files.length }} selected {{ noun(files.length) }}.
    </p>
    <form class="row" @submit.prevent="submit">
      <input v-model="question" type="text" aria-label="Ask about your documents" placeholder="Ask about your documents" autocomplete="off">
      <button type="submit" class="primary" :disabled="pending">Send</button>
    </form>
  </div>
</template>
