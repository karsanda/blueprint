import type { FoldersFile } from './state'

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
