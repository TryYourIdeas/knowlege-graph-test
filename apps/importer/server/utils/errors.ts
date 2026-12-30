import { BusyError, DirectoryError } from '../../domain/ingestion'

export function toHttpError(error: unknown) {
  if (error instanceof DirectoryError) return createError({ statusCode: 400, message: error.message })
  if (error instanceof BusyError) return createError({ statusCode: 409, message: error.message })
  console.error(error)
  return createError({ statusCode: 500, message: 'The operation failed. See the server log.' })
}
