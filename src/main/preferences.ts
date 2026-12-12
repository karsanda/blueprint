import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Preferences } from '../shared/api'
import { DEFAULT_PREFERENCES, isTextSize, parseClaudeOptions } from '../shared/preferences'
import { newerVersion, readRecord } from './layout/store'

/** From the same settings file as the colour theme; a value this version does not know reads as its default. */
export function readPreferences(file: string): Preferences {
  const saved = readRecord(file)
  if (saved?.version !== 1) return { ...DEFAULT_PREFERENCES }
  const options = typeof saved.claudeOptions === 'string' ? saved.claudeOptions : ''
  return {
    textSize: isTextSize(saved.textSize) ? saved.textSize : DEFAULT_PREFERENCES.textSize,
    notifications:
      typeof saved.notifications === 'boolean' ? saved.notifications : DEFAULT_PREFERENCES.notifications,
    claudeOptions: parseClaudeOptions(options).ok ? options : '',
  }
}

/** Keeps the theme and anything else in the file. */
export function writePreferences(file: string, preferences: Preferences): void {
  const saved = readRecord(file)
  if (newerVersion(saved)) return
  const state = { ...(saved?.version === 1 ? saved : { version: 1 }), ...preferences }
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(state))
  renameSync(temp, file)
}

export class PreferencesService {
  constructor(
    private current: Preferences,
    private readonly save: (preferences: Preferences) => void,
    private readonly changed: (preferences: Preferences) => void,
  ) {}

  get(): Preferences {
    return this.current
  }

  /** Arguments for each Claude session that starts from now on. */
  claudeArgs(): string[] {
    const parsed = parseClaudeOptions(this.current.claudeOptions)
    return parsed.ok ? parsed.args : []
  }

  /** Returns why the change is refused, or null once it holds. */
  set(patch: Partial<Preferences>): string | null {
    if (patch.claudeOptions !== undefined) {
      const parsed = parseClaudeOptions(patch.claudeOptions)
      if (!parsed.ok) return parsed.problem
    }
    const next = { ...this.current, ...patch }
    if (
      next.textSize === this.current.textSize &&
      next.notifications === this.current.notifications &&
      next.claudeOptions === this.current.claudeOptions
    )
      return null
    this.current = next
    this.save(next)
    this.changed(next)
    return null
  }
}
