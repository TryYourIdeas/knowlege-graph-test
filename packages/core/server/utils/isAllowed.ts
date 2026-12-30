const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/**
 * Protects the local API from other web sites. The host test stops DNS rebinding.
 * A JSON content type forces a preflight request, which this server does not accept.
 */
export function isAllowed(method: string, headers: Record<string, string | undefined>): boolean {
  if (!LOCAL_HOST.test(headers.host ?? '')) return false
  if (method === 'GET' || method === 'HEAD') return true
  return (headers['content-type'] ?? '').startsWith('application/json')
}
