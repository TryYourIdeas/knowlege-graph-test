import type { FailureSource } from '#core/domain/ports'
import type { Config } from '#core/infrastructure/config'

interface Observation {
  traceId: string; name: string; startTime: string; endTime?: string | null
  level: string; statusMessage?: string | null; input?: string | null; output?: string | null
}

/** A span can start this long before the period in which it ends. */
const LONGEST_SPAN_MS = 24 * 60 * 60_000
const MAX_PAGES = 20

export function createLangfuseFailures({ baseUrl, publicKey, secretKey }: NonNullable<Config['langfuse']>): FailureSource {
  const authorization = `Basic ${Buffer.from(`${publicKey}:${secretKey}`).toString('base64')}`

  async function observations(filter: Record<string, string>) {
    const rows: Observation[] = []
    let cursor: string | undefined
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = new URLSearchParams({ ...filter, fields: 'core,basic,io', limit: '100', ...(cursor && { cursor }) })
      const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/public/v2/observations?${query}`, {
        headers: { authorization }, signal: AbortSignal.timeout(30_000),
      })
      if (!response.ok) throw new Error(`Langfuse answered ${response.status}`)
      const body = await response.json() as { data: Observation[]; meta?: { cursor?: string } }
      rows.push(...body.data)
      cursor = body.meta?.cursor
      if (!cursor) break
    }
    return rows
  }

  return {
    async failures(from, to) {
      const rows = await observations({
        level: 'ERROR',
        fromStartTime: new Date(from.getTime() - LONGEST_SPAN_MS).toISOString(),
        toStartTime: to.toISOString(),
      })
      return rows
        .filter((row) => {
          const end = Date.parse(row.endTime ?? row.startTime)
          return end > from.getTime() && end <= to.getTime()
        })
        .map(row => ({ time: row.endTime ?? row.startTime, name: row.name, reason: row.statusMessage || 'No reason in the trace', traceId: row.traceId }))
        .sort((a, b) => a.time.localeCompare(b.time))
    },

    async trace(traceId) {
      const rows = await observations({ traceId })
      return rows.sort((a, b) => a.startTime.localeCompare(b.startTime)).map(row => ({
        name: row.name,
        ...(row.input && { input: row.input }),
        ...(row.output && { output: row.output }),
        ...(row.level === 'ERROR' && { error: row.statusMessage || 'No reason in the trace' }),
      }))
    },
  }
}
