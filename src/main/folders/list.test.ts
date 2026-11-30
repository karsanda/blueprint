import { describe, expect, it } from 'vitest'
import { FolderList } from './list'

const entry = (id: string) => ({ id })

function listOf(...ids: string[]): FolderList<{ id: string }> {
  const list = new FolderList<{ id: string }>()
  for (const id of ids) list.add(entry(id))
  return list
}

const ids = (list: FolderList<{ id: string }>): string[] => list.entries.map((e) => e.id)

describe('FolderList', () => {
  it('shows what it adds', () => {
    const list = listOf('a', 'b')
    expect(ids(list)).toEqual(['a', 'b'])
    expect(list.shown?.id).toBe('b')
  })

  it('shows an entry it holds, and refuses one it does not', () => {
    const list = listOf('a', 'b')
    expect(list.show('a')).toBe(true)
    expect(list.shown?.id).toBe('a')
    expect(list.show('x')).toBe(false)
    expect(list.shown?.id).toBe('a')
  })

  it('removing the shown entry shows the next one', () => {
    const list = listOf('a', 'b', 'c')
    list.show('b')
    expect(list.remove('b')?.id).toBe('b')
    expect(ids(list)).toEqual(['a', 'c'])
    expect(list.shown?.id).toBe('c')
  })

  it('removing the last entry while it shows shows the one before', () => {
    const list = listOf('a', 'b')
    list.remove('b')
    expect(list.shown?.id).toBe('a')
  })

  it('removing the only entry leaves none shown', () => {
    const list = listOf('a')
    list.remove('a')
    expect(list.entries).toEqual([])
    expect(list.shown).toBeUndefined()
  })

  it('removing a hidden entry keeps the shown one', () => {
    const list = listOf('a', 'b')
    list.remove('a')
    expect(ids(list)).toEqual(['b'])
    expect(list.shown?.id).toBe('b')
  })
})
