import type { ITheme } from '@xterm/xterm'
import type { Theme } from '../../../shared/api'

/**
 * Each palette is calm for long reading (#117): body text stands about 9.5 times as bright as its background
 * (10 in Light), colours at most 9, the brightest white at most 10. Colours blend toward the background to
 * get there, which keeps their hue and also lowers their saturation.
 */
const ANSI_BLUEPRINT = {
  black: '#112540',
  red: '#ff8a7a',
  green: '#8fdc9c',
  yellow: '#f6ca65',
  blue: '#7fb4ff',
  magenta: '#e3a6ff',
  cyan: '#8bdcea',
  white: '#cad6e7',
  brightBlack: '#6d8bb8',
  brightRed: '#ffb0a5',
  brightGreen: '#a7dcb5',
  brightYellow: '#e4ce96',
  brightBlue: '#a9cdff',
  brightMagenta: '#e8c2f9',
  brightCyan: '#a4d8e2',
  brightWhite: '#d7dbe0',
}

const ANSI_DARK = {
  black: '#112540',
  red: '#ff8a7a',
  green: '#7fc38c',
  yellow: '#d4af59',
  blue: '#7fb4ff',
  magenta: '#d89ef3',
  cyan: '#79bfcb',
  white: '#b0bac7',
  brightBlack: '#6d8bb8',
  brightRed: '#eaa299',
  brightGreen: '#91be9c',
  brightYellow: '#c7b281',
  brightBlue: '#96b6e3',
  brightMagenta: '#c8a9d7',
  brightCyan: '#8fbbc3',
  brightWhite: '#bcbdc0',
}

// Black is text on a light page, so it is the body text colour.
const ANSI_LIGHT = {
  black: '#2c3a48',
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
  brightWhite: '#273955',
}

export const XTERM_THEMES: Record<Theme, ITheme> = {
  blueprint: {
    background: '#162d4b',
    foreground: '#cfd6e0',
    cursor: '#ffc23d',
    cursorAccent: '#162d4b',
    selectionBackground: 'rgba(195,210,228,.26)',
    ...ANSI_BLUEPRINT,
  },
  light: {
    background: '#eceeed',
    foreground: '#2c3a48',
    cursor: '#b86e00',
    cursorAccent: '#eceeed',
    selectionBackground: 'rgba(63,93,126,.2)',
    ...ANSI_LIGHT,
  },
  dark: {
    background: '#0d131b',
    foreground: '#b3b9c2',
    cursor: '#ffc23d',
    cursorAccent: '#0d131b',
    selectionBackground: 'rgba(169,182,198,.25)',
    ...ANSI_DARK,
  },
}
