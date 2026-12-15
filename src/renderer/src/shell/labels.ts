import type { TextSize, ThemeChoice } from '../../../shared/api'

/** Settings and the palette name the choices alike. */
export const THEME_LABEL: Record<ThemeChoice, string> = {
  blueprint: 'Blueprint',
  light: 'Light',
  dark: 'Dark',
  system: 'Match the desktop',
}

export const THEME_CHOICES: readonly ThemeChoice[] = ['blueprint', 'light', 'dark', 'system']

export const SIZE_LABEL: Record<TextSize, string> = {
  smaller: 'Smaller',
  default: 'Default',
  larger: 'Larger',
  largest: 'Largest',
}
