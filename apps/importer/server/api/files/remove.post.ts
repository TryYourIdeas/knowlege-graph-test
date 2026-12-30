import { z } from 'zod'

const Body = z.object({ paths: z.array(z.string()).min(1) })

export default defineEventHandler(async (event) => {
  const { paths } = await readValidatedBody(event, Body.parse)
  const { ingestion } = await useContainer()
  await ingestion.remove(paths).catch((error) => { throw toHttpError(error) })
  return sendNoContent(event)
})
