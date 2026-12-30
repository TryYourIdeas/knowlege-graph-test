import { openDocument } from '../../../domain/view'

export default defineEventHandler(async (event) => {
  const { graph, originals } = await useContainer()
  const { path } = getQuery(event)
  const document = typeof path === 'string'
    ? await openDocument(graph, originals, path).catch((error) => { console.error(error) })
    : undefined
  if (!document) throw createError({ statusCode: 404, message: 'The file is not available' })
  setResponseHeaders(event, {
    'content-type': document.contentType,
    'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(document.name)}`,
    'x-content-type-options': 'nosniff',
  })
  return document.bytes
})
