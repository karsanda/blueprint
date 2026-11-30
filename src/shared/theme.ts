import type { Appearance, ThemeChoice } from './api'

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'blueprint' || value === 'light' || value === 'dark' || value === 'system'
}

/** Whether main sent an appearance: a choice, and a theme that is not `system`. */
export function isAppearance(value: unknown): value is Appearance {
  if (typeof value !== 'object' || value === null) return false
  const { choice, theme } = value as { choice?: unknown; theme?: unknown }
  return isThemeChoice(choice) && isThemeChoice(theme) && theme !== 'system'
}
