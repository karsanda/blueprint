/**
 * How the sidebar names a Folder: its last part, and the folder above it, with the home folder as `~`.
 * Plain string work on absolute POSIX paths, because shared code also builds for the renderer, which has no
 * `node:path`.
 */
export function folderLabel(folder: string, home: string): { name: string; parent: string } {
  const at = folder.lastIndexOf('/')
  const name = folder.slice(at + 1)
  // The root has no last part and nothing above it.
  if (name === '') return { name: folder, parent: '' }
  return { name, parent: underHome(at === 0 ? '/' : folder.slice(0, at), home) }
}

/** `path` with a leading `home` written as `~`; `/home/pinto2` is not under `/home/p`. */
function underHome(path: string, home: string): string {
  if (path === home) return '~'
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}
