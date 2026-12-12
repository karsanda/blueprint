import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Preferences } from '../shared/api'
import { DEFAULT_PREFERENCES } from '../shared/preferences'
import { PreferencesService, readPreferences, writePreferences } from './preferences'

const file = (): string => join(mkdtempSync(join(tmpdir(), 'bp-prefs-')), 'settings.json')

describe('preferences file', () => {
  it('reads the defaults when there is no file', () => {
    expect(readPreferences(file())).toEqual(DEFAULT_PREFERENCES)
  })

  it('keeps the colour theme beside the preferences', () => {
    const f = file()
    writeFileSync(f, JSON.stringify({ version: 1, theme: 'light' }))
    writePreferences(f, { textSize: 'larger', notifications: false, claudeOptions: '--model opus' })
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({
      version: 1,
      theme: 'light',
      textSize: 'larger',
      notifications: false,
      claudeOptions: '--model opus',
    })
    expect(readPreferences(f)).toEqual({
      textSize: 'larger',
      notifications: false,
      claudeOptions: '--model opus',
    })
  })

  it('reads a value it does not know as its default', () => {
    const f = file()
    writeFileSync(
      f,
      JSON.stringify({ version: 1, textSize: 'huge', notifications: 'no', claudeOptions: '--resume x' }),
    )
    expect(readPreferences(f)).toEqual(DEFAULT_PREFERENCES)
  })

  it('leaves a file from a newer Blueprint alone', () => {
    const f = file()
    writeFileSync(f, JSON.stringify({ version: 2 }))
    writePreferences(f, { ...DEFAULT_PREFERENCES, textSize: 'smaller' })
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({ version: 2 })
  })
})

describe('PreferencesService', () => {
  it('saves and announces a change', () => {
    const save = vi.fn<(p: Preferences) => void>()
    const changed = vi.fn<(p: Preferences) => void>()
    const service = new PreferencesService({ ...DEFAULT_PREFERENCES }, save, changed)
    expect(service.set({ notifications: false })).toBeNull()
    expect(service.get().notifications).toBe(false)
    expect(save).toHaveBeenCalledWith({ ...DEFAULT_PREFERENCES, notifications: false })
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('refuses Claude options Blueprint sets itself, and keeps the old ones', () => {
    const save = vi.fn<(p: Preferences) => void>()
    const service = new PreferencesService(
      { ...DEFAULT_PREFERENCES, claudeOptions: '--model opus' },
      save,
      vi.fn<(p: Preferences) => void>(),
    )
    expect(service.set({ claudeOptions: '--resume' })).toContain('--resume')
    expect(service.get().claudeOptions).toBe('--model opus')
    expect(service.claudeArgs()).toEqual(['--model', 'opus'])
    expect(save).not.toHaveBeenCalled()
  })

  it('does nothing for a change to the same values', () => {
    const changed = vi.fn<(p: Preferences) => void>()
    new PreferencesService({ ...DEFAULT_PREFERENCES }, vi.fn<(p: Preferences) => void>(), changed).set({
      textSize: 'default',
    })
    expect(changed).not.toHaveBeenCalled()
  })
})
