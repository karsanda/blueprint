import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Appearance, Theme, ThemeChoice } from '../shared/api'
import { isThemeChoice } from '../shared/theme'
import { newerVersion, readRecord } from './layout/store'

export { isThemeChoice }

/** Must match each theme's `--bp-bg`: it shows before a page draws. */
export const THEME_BACKGROUND: Record<Theme, string> = {
  blueprint: '#163b6a',
  light: '#eef2f8',
  dark: '#0d1b2e',
}

export function themeOf(choice: ThemeChoice, desktopIsDark: boolean): Theme {
  if (choice !== 'system') return choice
  return desktopIsDark ? 'dark' : 'light'
}

export function settingsFile(userData: string): string {
  return join(userData, 'settings.json')
}

export function readThemeChoice(file: string): ThemeChoice {
  const saved = readRecord(file)
  return saved?.version === 1 && isThemeChoice(saved.theme) ? saved.theme : 'blueprint'
}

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

export interface Desktop {
  readonly shouldUseDarkColors: boolean
  themeSource: 'system' | 'light' | 'dark'
  on(event: 'updated', listener: () => void): unknown
}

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
   * Native parts (folder picker, scroll bars) follow `themeSource`. Only while it is 'system' does
   * `shouldUseDarkColors` tell the desktop's look.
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
