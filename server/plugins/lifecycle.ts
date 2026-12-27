import { closeContainer, useContainer } from '../utils/container'

export default defineNitroPlugin((nitro) => {
  // The import queue continues at the start of the server, without a request.
  const connect = () => useContainer().catch(() => { setTimeout(connect, 60_000).unref() })
  connect()
  nitro.hooks.hook('close', closeContainer)
})
