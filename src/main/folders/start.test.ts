import { describe, expect, it } from 'vitest'
import { foldersToOpen } from './start'

const all = (): boolean => true

describe('foldersToOpen', () => {
  it('opens nothing on a first start with no Folder named', () => {
    expect(foldersToOpen(null, null, all)).toEqual({ open: [], shown: undefined })
  })

  it('opens the Folders that were open, and shows the one shown last', () => {
    const saved = { version: 1 as const, open: ['/a', '/b', '/c'], shown: '/b' }
    expect(foldersToOpen(saved, null, all)).toEqual({ open: ['/a', '/b', '/c'], shown: '/b' })
  })

  it('adds a named Folder after them and shows it, once when it was open already', () => {
    const saved = { version: 1 as const, open: ['/a', '/b'], shown: '/a' }
    expect(foldersToOpen(saved, '/n', all)).toEqual({ open: ['/a', '/b', '/n'], shown: '/n' })
    expect(foldersToOpen(saved, '/b', all)).toEqual({ open: ['/a', '/b'], shown: '/b' })
  })

  it('skips Folders that no longer exist, and then shows the last one that opens', () => {
    const saved = { version: 1 as const, open: ['/a', '/gone', '/b'], shown: '/gone' }
    expect(foldersToOpen(saved, null, (f) => f !== '/gone')).toEqual({ open: ['/a', '/b'], shown: '/b' })
  })
})
