import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foldersFile, readFoldersFile, RECENT_LIMIT, withRecent, writeFoldersFile } from './state'

// Counts the reads, so a test can see a write reads the file once.
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, readFileSync: vi.fn<typeof fs.readFileSync>(fs.readFileSync) }
})

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'folders-state-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('folders.json', () => {
  it('gives null for a missing file', () => {
    expect(readFoldersFile(foldersFile(dir))).toBeNull()
  })

  it('gives null for a broken file or another version', () => {
    const file = foldersFile(dir)
    writeFileSync(file, '{')
    expect(readFoldersFile(file)).toBeNull()
    writeFileSync(file, '{"version":2}')
    expect(readFoldersFile(file)).toBeNull()
  })

  it('reads the window bounds', () => {
    const file = foldersFile(dir)
    const window = { x: 1, y: 2, width: 800, height: 600, maximized: true }
    writeFileSync(file, JSON.stringify({ version: 1, window }))
    expect(readFoldersFile(file)).toEqual({ version: 1, window })
  })

  it('drops bounds that are not numbers', () => {
    const file = foldersFile(dir)
    writeFileSync(file, JSON.stringify({ version: 1, window: { x: '1', y: 2, width: 800, height: 600 } }))
    expect(readFoldersFile(file)).toEqual({ version: 1 })
  })

  it('writes the bounds and reads them back', () => {
    const file = foldersFile(dir)
    const window = { x: 5, y: 6, width: 700, height: 500, maximized: false }
    writeFoldersFile(file, { window })
    expect(readFoldersFile(file)).toEqual({ version: 1, window })
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('keeps the fields a later Blueprint wrote', () => {
    const file = foldersFile(dir)
    const before = { x: 1, y: 2, width: 3, height: 4, maximized: false }
    writeFileSync(file, JSON.stringify({ version: 1, window: before, other: 1 }))
    const window = { x: 5, y: 6, width: 700, height: 500, maximized: true }
    writeFoldersFile(file, { window })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, window, other: 1 })
  })

  it('reads the file once per write, so a file another Blueprint writes meanwhile is not read half old', () => {
    const file = foldersFile(dir)
    writeFileSync(file, JSON.stringify({ version: 1, later: true }))
    vi.mocked(readFileSync).mockClear()
    writeFoldersFile(file, { window: { x: 1, y: 2, width: 300, height: 200, maximized: false } })
    expect(vi.mocked(readFileSync).mock.calls.filter(([path]) => path === file)).toHaveLength(1)
  })

  it('leaves a newer version alone', () => {
    const file = foldersFile(dir)
    writeFileSync(file, '{"version":2,"other":true}')
    writeFoldersFile(file, { window: { x: 1, y: 2, width: 3, height: 4, maximized: false } })
    expect(readFileSync(file, 'utf8')).toBe('{"version":2,"other":true}')
  })

  it('writes the open, shown and recent Folders and the sidebar, and reads them back', () => {
    const file = foldersFile(dir)
    writeFoldersFile(file, { open: ['/a', '/b'], shown: '/b', recent: ['/c'], sidebar: false })
    expect(readFoldersFile(file)).toEqual({
      version: 1,
      open: ['/a', '/b'],
      shown: '/b',
      recent: ['/c'],
      sidebar: false,
    })
    writeFoldersFile(file, { shown: null })
    expect(readFoldersFile(file)?.shown).toBeUndefined()
    expect(readFoldersFile(file)?.open).toEqual(['/a', '/b'])
  })

  it('reads only absolute paths, each once, and keeps ten recent Folders', () => {
    const file = foldersFile(dir)
    const many = Array.from({ length: 12 }, (_, i) => `/r${i}`)
    writeFileSync(
      file,
      JSON.stringify({ version: 1, open: ['/a', 'b', 3, '/a'], shown: 'x', recent: many, sidebar: 'no' }),
    )
    expect(readFoldersFile(file)).toEqual({ version: 1, open: ['/a'], recent: many.slice(0, RECENT_LIMIT) })
  })
})

describe('withRecent', () => {
  it('puts the closed Folder first, once, and keeps ten', () => {
    const recent = Array.from({ length: RECENT_LIMIT }, (_, i) => `/r${i}`)
    expect(withRecent(recent, '/r3')).toEqual(['/r3', ...recent.filter((f) => f !== '/r3')])
    expect(withRecent(recent, '/new')).toEqual(['/new', ...recent.slice(0, RECENT_LIMIT - 1)])
  })
})
