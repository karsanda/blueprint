import type { ITheme } from '@xterm/xterm'
import type { Theme } from '../../../shared/api'

const ANSI_DARK = {
  black: '#112540',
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

const ANSI_LIGHT = {
  black: '#1f2d3d',
  red: '#a8343a',
  green: '#2e7048',
  yellow: '#8a5f00',
  blue: '#3f5d7e',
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

export const XTERM_THEMES: Record<Theme, ITheme> = {
  blueprint: {
    background: '#162d4b',
    foreground: '#e2e8f0',
    cursor: '#ffc23d',
    cursorAccent: '#162d4b',
    selectionBackground: 'rgba(195,210,228,.26)',
    ...ANSI_DARK,
  },
  light: {
    background: '#eceeed',
    foreground: '#1f2d3d',
    cursor: '#b86e00',
    cursorAccent: '#eceeed',
    selectionBackground: 'rgba(63,93,126,.2)',
    ...ANSI_LIGHT,
  },
  dark: {
    background: '#0d131b',
    foreground: '#d9e0e9',
    cursor: '#ffc23d',
    cursorAccent: '#0d131b',
    selectionBackground: 'rgba(169,182,198,.25)',
    ...ANSI_DARK,
  },
}
