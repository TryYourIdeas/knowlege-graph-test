/** GET without a body, JSON POST with one. Throws the message of the server. */
export async function request(url: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, body === undefined
    ? { signal }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
  if (!response.ok) {
    const data = await response.json().catch(() => undefined)
    throw new Error(data?.message || `The request failed (${response.status})`)
  }
  return response
}

export async function requestJson<T>(url: string): Promise<T> {
  return (await request(url)).json() as Promise<T>
}
