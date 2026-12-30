import type { GraphRepository, OriginalStore } from './ports'

/** Gives the original content of a file, only if the file is in the file index. */
export async function openDocument(graph: GraphRepository, originals: OriginalStore, path: string) {
  if (!(await graph.listFiles()).some(file => file.path === path)) return
  return {
    bytes: await originals.read(path),
    // Markdown and text go as plain text, so that the browser does not run content.
    contentType: /\.pdf$/i.test(path) ? 'application/pdf' : 'text/plain; charset=utf-8',
    name: path.split('/').pop()!,
  }
}
