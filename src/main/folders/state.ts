import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import type { WindowBounds } from '../../shared/api'
import { newerVersion, readRecord, validWindow } from '../layout/store'

/** How many recent Folders Blueprint keeps. */
export const RECENT_LIMIT = 10

export interface FoldersFile {
  version: 1
  window?: WindowBounds
  /** The open Folders, in the order they were added. */
  open?: string[]
  /** The shown Folder. */
  shown?: string
  /** The recent Folders, the one closed last first. */
  recent?: string[]
  /** Whether the sidebar shows; absent, it does. */
  sidebar?: boolean
}

/** What a write changes; `shown: null` removes the shown Folder. */
export interface FoldersPatch {
  window?: WindowBounds
  open?: string[]
  shown?: string | null
  recent?: string[]
  sidebar?: boolean
}

/** `<userData>/folders.json`. */
export function foldersFile(userData: string): string {
  return join(userData, 'folders.json')
}

/** Absolute paths only, each once, in order. */
function paths(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const valid = value.filter((p): p is string => typeof p === 'string' && isAbsolute(p))
  return [...new Set(valid)]
}

/** The file, or null when it is missing, broken, or from another version. Fields that are not valid are left out. */
export function readFoldersFile(file: string): FoldersFile | null {
  const parsed = readRecord(file)
  if (parsed?.version !== 1) return null
  const state: FoldersFile = { version: 1 }
  const window = validWindow(parsed.window)
  if (window) state.window = window
  const open = paths(parsed.open)
  if (open) state.open = open
  if (typeof parsed.shown === 'string' && isAbsolute(parsed.shown)) state.shown = parsed.shown
  const recent = paths(parsed.recent)
  if (recent) state.recent = recent.slice(0, RECENT_LIMIT)
  if (typeof parsed.sidebar === 'boolean') state.sidebar = parsed.sidebar
  return state
}

/**
 * Merges `patch` into the file and writes it whole through `<file>.<pid>.tmp`. Fields this Blueprint does not
 * know stay, and a newer version is left alone.
 */
export function writeFoldersFile(file: string, patch: FoldersPatch): void {
  // Read once: another Blueprint may write the file between two reads.
  const saved = readRecord(file)
  if (newerVersion(saved)) return
  // Every field of a version 1 file stays, the ones a later Blueprint added included.
  const state = saved?.version === 1 ? saved : { version: 1 }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (value === null) delete state[key]
    else state[key] = value
  }
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(state))
  renameSync(temp, file)
}

/** The recent Folders once `folder` closed: it comes first, once, and the list keeps `RECENT_LIMIT`. */
export function withRecent(recent: readonly string[], folder: string): string[] {
  return [folder, ...recent.filter((f) => f !== folder)].slice(0, RECENT_LIMIT)
}
