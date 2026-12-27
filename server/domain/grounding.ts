/**
 * Changes `[c:<chunkId>]` markers to numbers. It removes citations of chunks that no tool returned.
 * `seenText` is the text of the tool results, so that bracketed numbers of the documents stay.
 */
export function ground(answer: string, retrieved: Set<string>, seenText = ''): { answer: string; chunkIds: string[] } {
  const chunkIds: string[] = []
  const numbered = answer
    // Only the server gives citation numbers. `argv[1]` and numbers from a document are not citations.
    .replace(/(?<![\w\]])\[\d+\]/g, marker => (seenText.includes(marker) ? marker : ''))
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
