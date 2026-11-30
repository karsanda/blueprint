import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { WindowBounds } from '../../shared/api'
import { newerVersion, readRecord, validWindow } from '../layout/store'

export interface FoldersFile {
  version: 1
  window?: WindowBounds
}

/** `<userData>/folders.json`. */
export function foldersFile(userData: string): string {
  return join(userData, 'folders.json')
}

/** The file, or null when it is missing, broken, or from another version. */
export function readFoldersFile(file: string): FoldersFile | null {
  const parsed = readRecord(file)
  if (parsed?.version !== 1) return null
  const state: FoldersFile = { version: 1 }
  const window = validWindow(parsed.window)
  if (window) state.window = window
  return state
}

/**
 * Merges `patch` into the file and writes it whole through `<file>.<pid>.tmp`. Fields this Blueprint does not
 * know stay, and a newer version is left alone.
 */
export function writeFoldersFile(file: string, patch: { window?: WindowBounds }): void {
  // Read once: another Blueprint may write the file between two reads.
  const saved = readRecord(file)
  if (newerVersion(saved)) return
  // Every field of a version 1 file stays, the ones a later Blueprint added included.
  const state = saved?.version === 1 ? saved : { version: 1 }
  if (patch.window !== undefined) state.window = patch.window
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(state))
  renameSync(temp, file)
}
