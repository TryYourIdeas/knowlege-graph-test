import { connectAtStart } from '#core/server/utils/core'
import { closeContainer, useContainer } from '../utils/container'

export default defineNitroPlugin((nitro) => {
  // The import queue continues at the start of the server.
  connectAtStart(useContainer)
  nitro.hooks.hook('close', closeContainer)
})
