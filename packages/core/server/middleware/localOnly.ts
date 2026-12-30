export default defineEventHandler((event) => {
  if (!event.path.startsWith('/api/')) return
  if (!isAllowed(event.method, getRequestHeaders(event))) {
    throw createError({ statusCode: 403, statusMessage: 'Only local requests are permitted' })
  }
})
