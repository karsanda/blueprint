import type { ITheme } from '@xterm/xterm'
import type { Theme } from '../../../shared/api'

/** The ANSI colours on a dark sheet: Blueprint's and Dark's. */
const ANSI_DARK = {
  black: '#0b1a33',
  red: '#ff8a7a',
  green: '#8fdc9c',
  yellow: '#ffd166',
  blue: '#7fb4ff',
  magenta: '#e3a6ff',
  cyan: '#8fe3f0',
  white: '#dbe6f5',
  brightBlack: '#6d8bb8',
  brightRed: '#ffb0a5',
  brightGreen: '#b6efc0',
  brightYellow: '#ffe3a0',
  brightBlue: '#a9cdff',
  brightMagenta: '#f0c8ff',
  brightCyan: '#b8f1f8',
  brightWhite: '#ffffff',
}

/** The ANSI colours on Light's paper, dark enough to read there. */
const ANSI_LIGHT = {
  black: '#12305e',
  red: '#b3262e',
  green: '#1c7a45',
  yellow: '#8a5f00',
  blue: '#1d4f91',
  magenta: '#8a3fa0',
  cyan: '#0b6e80',
  white: '#5b6f8e',
  brightBlack: '#4f6587',
  brightRed: '#d0453c',
  brightGreen: '#2a9a5c',
  brightYellow: '#a87400',
  brightBlue: '#2f6bc0',
  brightMagenta: '#a656c0',
  brightCyan: '#178aa0',
  brightWhite: '#0b1f40',
}

/** Each theme's terminal colours: its sheet, its ink, its agent colour for the cursor, and its ANSI colours. */
export const XTERM_THEMES: Record<Theme, ITheme> = {
  blueprint: {
    background: '#0f2c52',
    foreground: '#e6f0ff',
    cursor: '#ffd166',
    cursorAccent: '#0f2c52',
    selectionBackground: 'rgba(207,227,255,.28)',
    ...ANSI_DARK,
  },
  light: {
    background: '#fbfcfe',
    foreground: '#12305e',
    cursor: '#b98200',
    cursorAccent: '#fbfcfe',
    selectionBackground: 'rgba(29,79,145,.2)',
    ...ANSI_LIGHT,
  },
  dark: {
    background: '#081221',
    foreground: '#dbe6f5',
    cursor: '#ffd166',
    cursorAccent: '#081221',
    selectionBackground: 'rgba(185,203,230,.25)',
    ...ANSI_DARK,
  },
}
