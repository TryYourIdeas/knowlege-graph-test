import { flushTracing } from '../utils/container'

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('close', flushTracing)
})
