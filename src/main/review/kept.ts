import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { folderKey } from '../layout/store'
import { isSessionId } from '../terminal/resume'

export interface KeptSession {
  base: string
  touched: string[]
}

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

export function keptReviewDir(userData: string, folder: string): string {
  return join(userData, 'review-kept', folderKey(folder))
}

/** Null for an id that is not a session id, so no id names a file outside `sessions`. */
function recordFile(dir: string, id: string): string | null {
  return isSessionId(id) ? join(dir, 'sessions', `${id}.json`) : null
}

export function writeKept(dir: string, id: string, session: KeptSession): void {
  const file = recordFile(dir, id)
  if (!file) return
  mkdirSync(join(dir, 'sessions'), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(session))
  renameSync(temp, file)
}

export function readKept(dir: string, id: string): KeptSession | undefined {
  const file = recordFile(dir, id)
  if (!file) return undefined
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return undefined
    if (!('base' in parsed) || !('touched' in parsed)) return undefined
    const { base, touched } = parsed
    if (typeof base !== 'string' || !/^[0-9a-f]{40,64}$/.test(base)) return undefined
    if (!Array.isArray(touched) || !touched.every((p) => typeof p === 'string')) return undefined
    return { base, touched }
  } catch {
    return undefined
  }
}

export function forgetKept(dir: string, id: string): void {
  const file = recordFile(dir, id)
  if (file) rmSync(file, { force: true })
}

/** With no session left, the whole dir goes, so its snapshot store starts afresh instead of growing. */
export function pruneKept(dir: string, now: number): void {
  const sessions = join(dir, 'sessions')
  let names: string[] = []
  try {
    names = readdirSync(sessions)
  } catch {
    // No sessions dir: nothing is kept.
  }
  let left = 0
  for (const name of names) {
    const file = join(sessions, name)
    try {
      if (name.endsWith('.json') && now - statSync(file).mtimeMs <= MAX_AGE_MS) {
        left++
        continue
      }
    } catch {
      // A record that vanished meanwhile counts as gone.
    }
    rmSync(file, { force: true })
  }
  if (left > 0) return
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {
    // Left for a later prune.
  }
}
