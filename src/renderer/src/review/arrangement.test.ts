import { describe, expect, it } from 'vitest'
import { arrangementFor, readListSize } from './arrangement'

describe('arrangementFor', () => {
  it('puts the list beside from 800 px', () => {
    expect(arrangementFor(800, 600, 'above')).toBe('beside')
    expect(arrangementFor(1200, 600, 'above')).toBe('beside')
  })
  it('puts the list above below 800 px', () => {
    expect(arrangementFor(799, 600, 'beside')).toBe('above')
  })
  it('keeps the arrangement at height 0, as for a pane in a column behind a zoom', () => {
    expect(arrangementFor(1200, 0, 'above')).toBe('above')
    expect(arrangementFor(600, 0, 'beside')).toBe('beside')
  })
  it('keeps the arrangement at width 0', () => {
    expect(arrangementFor(0, 600, 'beside')).toBe('beside')
    expect(arrangementFor(0, 600, 'above')).toBe('above')
  })
})

describe('readListSize', () => {
  it('gives the defaults without params', () => {
    expect(readListSize(undefined)).toEqual({ beside: 30, above: 35 })
    expect(readListSize({ listSize: null })).toEqual({ beside: 30, above: 35 })
  })
  it('keeps saved sizes', () => {
    expect(readListSize({ listSize: { beside: 40, above: 50 } })).toEqual({ beside: 40, above: 50 })
    expect(readListSize({ listSize: { beside: 15, above: 85 } })).toEqual({ beside: 15, above: 85 })
  })
  it('replaces each unusable size with its default', () => {
    expect(readListSize({ listSize: { beside: '40', above: 90 } })).toEqual({ beside: 30, above: 35 })
    expect(readListSize({ listSize: { beside: Number.NaN, above: 20 } })).toEqual({ beside: 30, above: 20 })
    expect(readListSize({ listSize: { beside: 10 } })).toEqual({ beside: 30, above: 35 })
  })
})
