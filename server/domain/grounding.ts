/** Changes `[c:<chunkId>]` markers to numbers. It removes citations of chunks that no tool returned. */
export function ground(answer: string, retrieved: Set<string>): { answer: string; chunkIds: string[] } {
  const chunkIds: string[] = []
  const numbered = answer
    // Only the server gives numbers.
    .replace(/\[\d+\]/g, '')
    .replace(/\[c:([^\]]*)\]/g, (_marker, list: string) =>
      list.split(/[,;]/)
        .map(id => id.trim().replace(/^c:/, ''))
        .filter(id => retrieved.has(id))
        .map((id) => {
          if (!chunkIds.includes(id)) chunkIds.push(id)
          return `[${chunkIds.indexOf(id) + 1}]`
        })
        .join(''))
  return { answer: numbered.trim(), chunkIds }
}
