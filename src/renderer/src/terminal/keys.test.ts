import { expect, test } from 'vitest'
import { folderKeyAction, paletteKey, terminalKeyAction, workspaceKeyAction } from './keys'

const codeOf = (k: string): string =>
  /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : /^\d$/.test(k) ? `Digit${k}` : k

const key = (
  k: string,
  mods: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean; composing?: boolean } = {},
  type = 'keydown',
) => ({
  type,
  key: k,
  code: codeOf(k),
  ctrlKey: !!mods.ctrl,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt,
  metaKey: !!mods.meta,
  isComposing: !!mods.composing,
})

const cs = { ctrl: true, shift: true }
const csa = { ctrl: true, shift: true, alt: true }

test('Ctrl+Shift+C copies', () => {
  expect(terminalKeyAction(key('C', { ctrl: true, shift: true }))).toBe('copy')
  expect(terminalKeyAction(key('c', { ctrl: true, shift: true }))).toBe('copy')
})

test('Ctrl+Shift+V and Shift+Insert paste', () => {
  expect(terminalKeyAction(key('V', { ctrl: true, shift: true }))).toBe('paste')
  expect(terminalKeyAction(key('Insert', { shift: true }))).toBe('paste')
})

test('Ctrl+C and Ctrl+V go to the program', () => {
  expect(terminalKeyAction(key('c', { ctrl: true }))).toBeNull()
  expect(terminalKeyAction(key('v', { ctrl: true }))).toBeNull()
  expect(terminalKeyAction(key('C', { ctrl: true, shift: true, alt: true }))).toBeNull()
})

test('Ctrl+Shift+F finds, and Ctrl+F stays with the program', () => {
  expect(terminalKeyAction(key('F', cs))).toBe('find')
  expect(terminalKeyAction(key('f', { ctrl: true }))).toBeNull()
  expect(terminalKeyAction(key('F', csa))).toBeNull()
})

test('Cmd+F finds on macOS only', () => {
  expect(terminalKeyAction(key('f', { meta: true }), true)).toBe('find')
  expect(terminalKeyAction(key('f', { meta: true }))).toBeNull()
  expect(terminalKeyAction(key('f', { meta: true, shift: true }), true)).toBeNull()
})

test('Ctrl+Shift+P opens the palette, and Cmd+Shift+P on macOS', () => {
  expect(paletteKey(key('P', cs))).toBe(true)
  expect(paletteKey(key('p', { ctrl: true }))).toBe(false)
  expect(paletteKey(key('P', csa))).toBe(false)
  expect(paletteKey(key('P', { meta: true, shift: true }), true)).toBe(true)
  expect(paletteKey(key('P', { meta: true, shift: true }))).toBe(false)
  expect(paletteKey(key('P', cs, 'keyup'))).toBe(false)
})

test('only keydown acts', () => {
  expect(terminalKeyAction(key('V', { ctrl: true, shift: true }, 'keyup'))).toBeNull()
})

test('Ctrl+Shift+H, J, K and L move the focus', () => {
  expect(['H', 'J', 'K', 'L'].map((k) => workspaceKeyAction(key(k, cs)))).toEqual([
    { kind: 'focus', direction: 'left' },
    { kind: 'focus', direction: 'down' },
    { kind: 'focus', direction: 'up' },
    { kind: 'focus', direction: 'right' },
  ])
})

test('adding Alt moves the tab instead', () => {
  expect(['H', 'J', 'K', 'L'].map((k) => workspaceKeyAction(key(k, csa)))).toEqual([
    { kind: 'move', direction: 'left' },
    { kind: 'move', direction: 'down' },
    { kind: 'move', direction: 'up' },
    { kind: 'move', direction: 'right' },
  ])
})

test('Ctrl+Shift+T, N and Z open tabs and zoom', () => {
  expect(workspaceKeyAction(key('T', cs))).toEqual({ kind: 'new', tab: 'shell' })
  expect(workspaceKeyAction(key('N', cs))).toEqual({ kind: 'new', tab: 'claude' })
  expect(workspaceKeyAction(key('Z', cs))).toEqual({ kind: 'zoom' })
})

test('Ctrl+Shift+1 to 4 are no workspace keys: they show Folders', () => {
  // With Shift held, the digit keys type `!`, `@`, `#` and `$`: the physical key is what counts.
  expect(
    ['!', '@', '#', '$'].map((k, i) => workspaceKeyAction({ ...key(k, cs), code: `Digit${i + 1}` })),
  ).toEqual([null, null, null, null])
})

test('Ctrl+Tab and Ctrl+Shift+Tab switch tabs', () => {
  expect(workspaceKeyAction(key('Tab', { ctrl: true }))).toEqual({ kind: 'next-tab' })
  expect(workspaceKeyAction(key('Tab', cs))).toEqual({ kind: 'previous-tab' })
})

test('keys programs can tell apart are left alone', () => {
  expect(workspaceKeyAction(key('ArrowLeft', cs))).toBeNull()
  expect(workspaceKeyAction(key('h', { ctrl: true }))).toBeNull()
  expect(workspaceKeyAction(key('c', { alt: true }))).toBeNull()
  expect(workspaceKeyAction(key('C', cs))).toBeNull()
  expect(workspaceKeyAction(key('V', cs))).toBeNull()
  expect(workspaceKeyAction(key('Z', csa))).toBeNull()
  expect(workspaceKeyAction(key('H', { ...cs, meta: true }))).toBeNull()
})

test('a key up, or a key while composing, is left alone', () => {
  expect(workspaceKeyAction(key('H', cs, 'keyup'))).toBeNull()
  expect(workspaceKeyAction(key('H', { ...cs, composing: true }))).toBeNull()
})

test('Ctrl+Shift+O adds a Folder, Ctrl+Shift+B hides or shows the sidebar', () => {
  expect(folderKeyAction(key('O', cs))).toEqual({ kind: 'add-folder' })
  expect(folderKeyAction(key('B', cs))).toEqual({ kind: 'toggle-sidebar' })
})

test('Ctrl+Shift+1 to 9 show the first to ninth open Folder, whatever character Shift makes', () => {
  expect(folderKeyAction({ ...key('1', cs), key: '!' })).toEqual({ kind: 'show-folder', index: 0 })
  expect(folderKeyAction({ ...key('9', cs), key: '(' })).toEqual({ kind: 'show-folder', index: 8 })
  expect(folderKeyAction(key('0', cs))).toBeNull()
})

test('the Folder keys need Ctrl and Shift alone, on a key press', () => {
  expect(folderKeyAction(key('o', { ctrl: true }))).toBeNull()
  expect(folderKeyAction(key('B', csa))).toBeNull()
  expect(folderKeyAction(key('B', { ...cs, meta: true }))).toBeNull()
  expect(folderKeyAction(key('B', { ...cs, composing: true }))).toBeNull()
  expect(folderKeyAction(key('B', cs, 'keyup'))).toBeNull()
})

test('no Folder key is a workspace key', () => {
  for (const k of ['O', 'B', '1', '5', '9']) expect(workspaceKeyAction(key(k, cs))).toBeNull()
})
