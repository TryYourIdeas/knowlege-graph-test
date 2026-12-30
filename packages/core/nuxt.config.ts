import { fileURLToPath } from 'node:url'

// The shared layer of the two applications.
export default defineNuxtConfig({
  alias: { '#core': fileURLToPath(new URL('.', import.meta.url)) },
})
