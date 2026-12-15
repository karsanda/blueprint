import { expect, test } from 'vitest'
import { filterEntries, paletteEntries } from './actions'

const folders = [{ name: 'blueprint' }, { name: 'notes' }]

const titles = (entries: { title: string }[]) => entries.map((e) => e.title)

test('in a Folder, the palette lists the Folder actions with their keys, then the rest', () => {
  const entries = paletteEntries({ platform: 'linux', inFolder: true, terminal: true, folders })
  expect(entries.find((e) => e.id === 'new-shell')).toEqual({
    id: 'new-shell',
    title: 'New shell',
    keys: 'Ctrl+Shift+T',
  })
  expect(entries.find((e) => e.id === 'find')?.keys).toBe('Ctrl+Shift+F')
  expect(entries.find((e) => e.id === 'show-folder:1')).toEqual({
    id: 'show-folder:1',
    title: 'Show Folder: notes',
    keys: 'Ctrl+Shift+2',
  })
  expect(titles(entries)).toContain('Theme: Dark')
  expect(titles(entries)).toContain('Text size: Larger')
  expect(entries.find((e) => e.id === 'settings')).toEqual({ id: 'settings', title: 'Open Settings' })
})

test('on macOS, keys show as the Developer presses them there', () => {
  const entries = paletteEntries({ platform: 'darwin', inFolder: true, terminal: true, folders })
  expect(entries.find((e) => e.id === 'find')?.keys).toBe('Ctrl+Shift+F, Cmd+F')
  expect(entries.find((e) => e.id === 'add-folder')?.keys).toBe('Ctrl+Shift+O, Cmd+O')
})

test('without a Folder, only actions that need none', () => {
  const ids = paletteEntries({ platform: 'linux', inFolder: false, terminal: false, folders }).map(
    (e) => e.id,
  )
  expect(ids).not.toContain('new-shell')
  expect(ids).not.toContain('zoom')
  expect(ids).not.toContain('find')
  expect(ids).toContain('add-folder')
  expect(ids).toContain('theme:dark')
})

test('find needs a terminal with the keyboard', () => {
  const ids = paletteEntries({ platform: 'linux', inFolder: true, terminal: false, folders }).map((e) => e.id)
  expect(ids).not.toContain('find')
  expect(ids).toContain('new-shell')
})

test('a tenth Folder shows with no key', () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({ name: `f${i}` }))
  const entries = paletteEntries({ platform: 'linux', inFolder: false, terminal: false, folders: ten })
  expect(entries.find((e) => e.id === 'show-folder:9')).toEqual({
    id: 'show-folder:9',
    title: 'Show Folder: f9',
  })
})

test('the filter keeps the entries whose title holds every word, in any case and order', () => {
  const entries = paletteEntries({ platform: 'linux', inFolder: true, terminal: true, folders })
  expect(titles(filterEntries(entries, 'SHELL new'))).toEqual(['New shell'])
  expect(titles(filterEntries(entries, '  dark '))).toEqual(['Theme: Dark'])
  expect(filterEntries(entries, 'nothing like this')).toEqual([])
  expect(filterEntries(entries, '')).toEqual(entries)
})
