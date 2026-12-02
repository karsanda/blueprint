import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import type { WindowBounds } from '../../shared/api'
import { newerVersion, readRecord, validWindow } from '../layout/store'

export const RECENT_LIMIT = 10

export interface FoldersFile {
  version: 1
  window?: WindowBounds
  open?: string[]
  shown?: string
  recent?: string[]
  sidebar?: boolean
}

export interface FoldersPatch {
  window?: WindowBounds
  open?: string[]
  shown?: string | null
  recent?: string[]
  sidebar?: boolean
}

export function foldersFile(userData: string): string {
  return join(userData, 'folders.json')
}

function paths(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const valid = value.filter((p): p is string => typeof p === 'string' && isAbsolute(p))
  return [...new Set(valid)]
}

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

export function writeFoldersFile(file: string, patch: FoldersPatch): void {
  // Read once: another Blueprint may write the file between two reads.
  const saved = readRecord(file)
  if (newerVersion(saved)) return
  // Fields a later Blueprint added stay.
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

export function withRecent(recent: readonly string[], folder: string): string[] {
  return [folder, ...recent.filter((f) => f !== folder)].slice(0, RECENT_LIMIT)
}
