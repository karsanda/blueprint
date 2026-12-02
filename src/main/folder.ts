import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import type { FolderState } from '../shared/api'

/** Unpackaged, the first positional argument is the app entry passed to Electron. */
export function resolveFolder(argv: string[], opts: { packaged: boolean; cwd: string }): FolderState {
  const positional = argv.slice(1).filter((a) => !a.startsWith('-'))
  const arg = (opts.packaged ? positional : positional.slice(1))[0]
  if (arg === undefined) return { folder: null }
  const path = resolve(opts.cwd, arg)
  return isDirectory(path) ? { folder: path } : { folder: null, problem: `Not a folder: ${path}` }
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}
