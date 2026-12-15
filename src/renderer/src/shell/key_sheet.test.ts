import { describe, expect, it } from 'vitest'
import {
  folderKeyAction,
  type KeyInput,
  paletteKey,
  terminalKeyAction,
  workspaceKeyAction,
} from '../terminal/keys'
import { type Chord, chordLabel, KEY_GROUPS, keyGroups, rowLabel } from './key_sheet'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => `Key${c}`)
const DIGITS = '0123456789'.split('').map((d) => `Digit${d}`)
const CODES = [...LETTERS, ...DIGITS, 'Tab', 'Insert']

function keyOf(code: string): string {
  if (code.startsWith('Key')) return code.slice(3).toLowerCase()
  if (code.startsWith('Digit')) return code.slice(5)
  return code
}

function press(code: string, ctrl: boolean, shift: boolean, alt: boolean): KeyInput {
  return {
    type: 'keydown',
    key: keyOf(code),
    code,
    ctrlKey: ctrl,
    shiftKey: shift,
    altKey: alt,
    metaKey: false,
  }
}

function acts(e: KeyInput): boolean {
  return (
    terminalKeyAction(e) !== null ||
    workspaceKeyAction(e) !== null ||
    folderKeyAction(e) !== null ||
    paletteKey(e)
  )
}

const id = (code: string, ctrl: boolean, shift: boolean, alt: boolean): string =>
  `${ctrl ? 'Ctrl+' : ''}${shift ? 'Shift+' : ''}${alt ? 'Alt+' : ''}${code}`

/** The chords the list names for every platform, as ids; the Cmd rows and Escape belong to no key reader. */
function listed(): Set<string> {
  const out = new Set<string>()
  for (const group of KEY_GROUPS)
    for (const row of group.rows) {
      if (row.mac) continue
      for (const chord of row.chords)
        for (const code of chord.codes)
          if (code !== 'Escape') out.add(id(code, !!chord.ctrl, !!chord.shift, !!chord.alt))
    }
  return out
}

const cmd = (platform: string) =>
  keyGroups(platform)
    .flatMap((g) => g.rows)
    .filter((r) => r.chords.some((c) => c.cmd))

describe('the key sheet', () => {
  it('lists every chord a key reader acts on', () => {
    const missing: string[] = []
    const names = listed()
    for (const code of CODES)
      for (const ctrl of [false, true])
        for (const shift of [false, true])
          for (const alt of [false, true])
            if (acts(press(code, ctrl, shift, alt)) && !names.has(id(code, ctrl, shift, alt)))
              missing.push(id(code, ctrl, shift, alt))
    expect(missing).toEqual([])
  })

  it('lists no chord that does nothing', () => {
    const dead = [...listed()].filter((name) => {
      const parts = name.split('+')
      const code = parts.at(-1) ?? ''
      return !acts(press(code, parts.includes('Ctrl'), parts.includes('Shift'), parts.includes('Alt')))
    })
    expect(dead).toEqual([])
  })

  it('names keys as the release notes do', () => {
    const hjkl: Chord = { ctrl: true, shift: true, codes: ['KeyH', 'KeyJ', 'KeyK', 'KeyL'] }
    expect(chordLabel(hjkl)).toBe('Ctrl+Shift+H / J / K / L')
    expect(chordLabel({ ctrl: true, shift: true, codes: ['Digit1', 'Digit9'], range: true })).toBe(
      'Ctrl+Shift+1 to 9',
    )
    expect(chordLabel({ cmd: true, codes: ['KeyO'] })).toBe('Cmd+O')
    expect(chordLabel({ ctrl: true, codes: ['Tab'] })).toBe('Ctrl+Tab')
    expect(
      rowLabel({
        chords: [
          { ctrl: true, shift: true, codes: ['KeyV'] },
          { shift: true, codes: ['Insert'] },
        ],
        does: '',
      }),
    ).toBe('Ctrl+Shift+V, Shift+Insert')
  })

  it('shows the Cmd rows on macOS only', () => {
    expect(cmd('linux')).toEqual([])
    expect(cmd('darwin').length).toBeGreaterThan(0)
  })
})
