import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Appearance, Theme, ThemeChoice } from '../shared/api'
import { newerVersion, readRecord } from './layout/store'

/** Each theme's window background, which shows before a page draws: the theme's `--bp-bg`. */
export const THEME_BACKGROUND: Record<Theme, string> = {
  blueprint: '#163b6a',
  light: '#eef2f8',
  dark: '#0d1b2e',
}

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'blueprint' || value === 'light' || value === 'dark' || value === 'system'
}

/** The theme a choice draws in: Match the desktop is Dark on a dark desktop and Light on a light one. */
export function themeOf(choice: ThemeChoice, desktopIsDark: boolean): Theme {
  if (choice !== 'system') return choice
  return desktopIsDark ? 'dark' : 'light'
}

/** `<userData>/settings.json`: the Developer's choices that hold for every Folder. */
export function settingsFile(userData: string): string {
  return join(userData, 'settings.json')
}

/** The saved theme choice; Blueprint when there is none, or the file is broken or from another version. */
export function readThemeChoice(file: string): ThemeChoice {
  const saved = readRecord(file)
  return saved?.version === 1 && isThemeChoice(saved.theme) ? saved.theme : 'blueprint'
}

/**
 * Writes the theme choice whole through `<file>.<pid>.tmp`, keeping fields this Blueprint does not know, and
 * leaving a newer version alone.
 */
export function writeThemeChoice(file: string, theme: ThemeChoice): void {
  const saved = readRecord(file)
  if (newerVersion(saved)) return
  const state = saved?.version === 1 ? saved : { version: 1 }
  state.theme = theme
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(state))
  renameSync(temp, file)
}

/** What the desktop tells about its appearance: Electron's `nativeTheme`, or a test's stand-in. */
export interface Desktop {
  readonly shouldUseDarkColors: boolean
  themeSource: 'system' | 'light' | 'dark'
  on(event: 'updated', listener: () => void): unknown
}

/**
 * The Developer's theme choice and the theme it draws in now. `changed` hears every change of either: a new
 * choice, or the desktop turning light or dark while the choice follows it.
 */
export class AppearanceService {
  private current: Appearance

  constructor(
    private choice: ThemeChoice,
    private readonly desktop: Desktop,
    private readonly save: (choice: ThemeChoice) => void,
    private readonly changed: (appearance: Appearance) => void,
  ) {
    this.follow()
    this.current = this.read()
    desktop.on('updated', () => this.update())
  }

  get(): Appearance {
    return this.current
  }

  set(choice: ThemeChoice): void {
    if (choice === this.choice) return
    this.choice = choice
    this.save(choice)
    this.follow()
    this.update()
  }

  /**
   * Native parts, such as the folder picker and scroll bars, take a light or dark look with the theme. Match
   * the desktop leaves them to the desktop, and only then does `shouldUseDarkColors` tell the desktop's look.
   */
  private follow(): void {
    const source = this.choice === 'system' ? 'system' : this.choice === 'light' ? 'light' : 'dark'
    if (this.desktop.themeSource !== source) this.desktop.themeSource = source
  }

  private read(): Appearance {
    return { choice: this.choice, theme: themeOf(this.choice, this.desktop.shouldUseDarkColors) }
  }

  private update(): void {
    const next = this.read()
    if (next.choice === this.current.choice && next.theme === this.current.theme) return
    this.current = next
    this.changed(next)
  }
}
