import type { FoldersFile } from './state'

/**
 * The Folders a start opens, in order, and the one it shows: the ones open when Blueprint last quit that
 * still exist, then the named one if it was not among them. The named one shows; else the one shown last,
 * if it opens; else the last one opened.
 */
export function foldersToOpen(
  saved: FoldersFile | null,
  named: string | null,
  exists: (folder: string) => boolean,
): { open: string[]; shown: string | undefined } {
  const open = (saved?.open ?? []).filter(exists)
  if (named !== null && !open.includes(named)) open.push(named)
  const last = saved?.shown
  const shown = named ?? (last !== undefined && open.includes(last) ? last : open.at(-1))
  return { open, shown }
}
