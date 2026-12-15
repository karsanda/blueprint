/** One key combination, by physical key code as `terminal/keys.ts` reads them. */
export interface Chord {
  ctrl?: boolean
  shift?: boolean
  alt?: boolean
  cmd?: boolean
  codes: string[]
  /** The codes are the first and last of a run, such as 1 to 9. */
  range?: boolean
}

export interface KeyRow {
  chords: Chord[]
  does: string
  /** Only on macOS, where the app menu adds it. */
  mac?: boolean
}

export interface KeyGroup {
  title: string
  rows: KeyRow[]
}

const HJKL = ['KeyH', 'KeyJ', 'KeyK', 'KeyL']

/** A test checks this list against the key readers both ways: add a row with each new key. */
export const KEY_GROUPS: KeyGroup[] = [
  {
    title: 'Terminals',
    rows: [
      { chords: [{ ctrl: true, shift: true, codes: ['KeyC'] }], does: 'Copy' },
      { chords: [{ cmd: true, codes: ['KeyC'] }], does: 'Copy', mac: true },
      {
        chords: [
          { ctrl: true, shift: true, codes: ['KeyV'] },
          { shift: true, codes: ['Insert'] },
        ],
        does: 'Paste',
      },
      { chords: [{ cmd: true, codes: ['KeyV'] }], does: 'Paste', mac: true },
      { chords: [{ ctrl: true, shift: true, codes: ['KeyF'] }], does: 'Find text in the terminal' },
      { chords: [{ cmd: true, codes: ['KeyF'] }], does: 'Find text in the terminal', mac: true },
    ],
  },
  {
    title: 'Panes and tabs',
    rows: [
      {
        chords: [{ ctrl: true, shift: true, codes: HJKL }],
        does: 'Move the keyboard to the pane left / below / above / right',
      },
      { chords: [{ ctrl: true, shift: true, alt: true, codes: HJKL }], does: 'Move the tab to that pane' },
      { chords: [{ ctrl: true, codes: ['Tab'] }], does: 'Next tab' },
      { chords: [{ ctrl: true, shift: true, codes: ['Tab'] }], does: 'Previous tab' },
      { chords: [{ ctrl: true, shift: true, codes: ['KeyN'] }], does: 'New Claude session' },
      { chords: [{ ctrl: true, shift: true, codes: ['KeyT'] }], does: 'New shell' },
      {
        chords: [{ ctrl: true, shift: true, codes: ['KeyZ'] }],
        does: 'Zoom the pane in or out',
      },
    ],
  },
  {
    title: 'Folders',
    rows: [
      { chords: [{ ctrl: true, shift: true, codes: ['KeyO'] }], does: 'Add a Folder' },
      { chords: [{ cmd: true, codes: ['KeyO'] }], does: 'Add a Folder', mac: true },
      { chords: [{ ctrl: true, shift: true, codes: ['KeyB'] }], does: 'Hide or show the sidebar' },
      {
        chords: [{ ctrl: true, shift: true, codes: ['KeyY'] }],
        does: 'Go to the next Claude session that needs you, in any Folder',
      },
      {
        chords: [
          {
            ctrl: true,
            shift: true,
            codes: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'],
            range: true,
          },
        ],
        does: 'Show the first to ninth open Folder',
      },
    ],
  },
  {
    title: 'Settings',
    rows: [{ chords: [{ codes: ['Escape'] }], does: 'Close Settings' }],
  },
]

export function keyGroups(platform: string): KeyGroup[] {
  const mac = platform === 'darwin'
  return KEY_GROUPS.map((g) => ({ ...g, rows: g.rows.filter((r) => mac || !r.mac) }))
}

function keyName(code: string): string {
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  return code
}

export function chordLabel(chord: Chord): string {
  const mods = [chord.cmd && 'Cmd', chord.ctrl && 'Ctrl', chord.shift && 'Shift', chord.alt && 'Alt'].filter(
    Boolean,
  )
  const names = chord.codes.map(keyName)
  const keys = chord.range ? `${names[0]} to ${names.at(-1)}` : names.join(' / ')
  return [...mods, keys].join('+')
}

export function rowLabel(row: KeyRow): string {
  return row.chords.map(chordLabel).join(', ')
}
