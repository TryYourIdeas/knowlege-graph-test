import { z } from 'zod'

const Body = z.object({ directory: z.string().min(1) })

export default defineEventHandler(async (event) => {
  const { directory } = await readValidatedBody(event, Body.parse)
  const { ingestion } = await useContainer()
  await ingestion.start(directory).catch((error) => { throw toHttpError(error) })
  setResponseStatus(event, 202)
  return ingestion.state()
})
