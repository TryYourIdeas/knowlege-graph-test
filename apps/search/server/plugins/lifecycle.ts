import { closeContainer, useContainer } from '../utils/container'
import { startFailureReports } from '../utils/reports'

export default defineNitroPlugin((nitro) => {
  // The import queue continues at the start of the server, without a request.
  const connect = () => useContainer().catch(() => { setTimeout(connect, 60_000).unref() })
  connect()
  const stopReports = startFailureReports()
  nitro.hooks.hook('close', async () => {
    stopReports()
    await closeContainer()
  })
})
