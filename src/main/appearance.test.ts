import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Appearance, ThemeChoice } from '../shared/api'
import {
  AppearanceService,
  type Desktop,
  readThemeChoice,
  settingsFile,
  themeOf,
  writeThemeChoice,
} from './appearance'

/** A desktop whose look the test turns light or dark, as `nativeTheme` does. */
function fakeDesktop(dark: boolean): Desktop & { turn(dark: boolean): void } {
  const listeners: (() => void)[] = []
  let desktopDark = dark
  const desktop = {
    themeSource: 'system' as Desktop['themeSource'],
    // As Electron's: the desktop's look only while the source is `system`.
    get shouldUseDarkColors(): boolean {
      return desktop.themeSource === 'system' ? desktopDark : desktop.themeSource === 'dark'
    },
    on(_event: 'updated', listener: () => void): void {
      listeners.push(listener)
    },
    turn(next: boolean): void {
      desktopDark = next
      for (const l of listeners) l()
    },
  }
  return desktop
}

describe('themeOf', () => {
  it('draws a picked theme as it is, and Match the desktop as Light or Dark', () => {
    expect(themeOf('blueprint', true)).toBe('blueprint')
    expect(themeOf('light', true)).toBe('light')
    expect(themeOf('system', true)).toBe('dark')
    expect(themeOf('system', false)).toBe('light')
  })
})

describe('settings.json', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'settings-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('gives Blueprint for a missing, broken or unknown choice', () => {
    const file = settingsFile(dir)
    expect(readThemeChoice(file)).toBe('blueprint')
    writeFileSync(file, '{')
    expect(readThemeChoice(file)).toBe('blueprint')
    writeFileSync(file, '{"version":1,"theme":"neon"}')
    expect(readThemeChoice(file)).toBe('blueprint')
  })

  it('writes the choice, keeps fields it does not know, and leaves a newer version alone', () => {
    const file = settingsFile(dir)
    writeFileSync(file, '{"version":1,"other":true}')
    writeThemeChoice(file, 'dark')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, other: true, theme: 'dark' })
    expect(readThemeChoice(file)).toBe('dark')
    writeFileSync(file, '{"version":2}')
    writeThemeChoice(file, 'light')
    expect(readFileSync(file, 'utf8')).toBe('{"version":2}')
  })
})

/** A service on a fake desktop, with what it saved and every change it reported. */
function service(choice: ThemeChoice, dark: boolean) {
  const desktop = fakeDesktop(dark)
  const saved: ThemeChoice[] = []
  const changes: Appearance[] = []
  const svc = new AppearanceService(
    choice,
    desktop,
    (c) => saved.push(c),
    (a) => changes.push(a),
  )
  return { svc, desktop, saved, changes }
}

describe('AppearanceService', () => {
  it('saves a new choice, and says what it draws in', () => {
    const { svc, saved, changes, desktop } = service('blueprint', true)
    expect(svc.get()).toEqual({ choice: 'blueprint', theme: 'blueprint' })
    svc.set('light')
    expect(saved).toEqual(['light'])
    expect(changes).toEqual([{ choice: 'light', theme: 'light' }])
    // Native parts, such as the folder picker, look light too.
    expect(desktop.themeSource).toBe('light')
    svc.set('light')
    expect(saved).toEqual(['light'])
  })

  it('follows the desktop while the choice is Match the desktop, and only then', () => {
    const { svc, desktop, changes } = service('system', false)
    expect(svc.get().theme).toBe('light')
    desktop.turn(true)
    expect(changes).toEqual([{ choice: 'system', theme: 'dark' }])
    svc.set('blueprint')
    desktop.turn(false)
    expect(changes.at(-1)).toEqual({ choice: 'blueprint', theme: 'blueprint' })
    svc.set('system')
    expect(desktop.themeSource).toBe('system')
    expect(changes.at(-1)).toEqual({ choice: 'system', theme: 'light' })
  })
})
