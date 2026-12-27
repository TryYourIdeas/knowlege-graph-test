import type { FileEntry } from '../../shared/types'

export default defineEventHandler(async (): Promise<FileEntry[]> => {
  const { graph } = await useContainer()
  return (await graph.listFiles()).map(({ hash: _hash, ...entry }) => entry)
})
