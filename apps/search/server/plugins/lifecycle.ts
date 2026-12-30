import { connectAtStart, flushTracing } from '#core/server/utils/core'
import { useContainer } from '../utils/container'
import { startFailureReports } from '../utils/reports'

export default defineNitroPlugin((nitro) => {
  connectAtStart(useContainer)
  const stopReports = startFailureReports()
  nitro.hooks.hook('close', async () => {
    stopReports()
    await flushTracing()
  })
})
