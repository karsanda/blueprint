import { describe, expect, it } from 'vitest'
import { WheelRows, wheelRows } from './wheel'

describe('wheelRows', () => {
  it('moves as many pixels as the step asks for', () => {
    expect(wheelRows(120, 0, 20, 30)).toBe(6)
    expect(wheelRows(-40, 0, 20, 30)).toBe(-2)
  })

  it('moves lines and pages as asked', () => {
    expect(wheelRows(3, 1, 20, 30)).toBe(3)
    expect(wheelRows(-1, 2, 20, 30)).toBe(-30)
  })

  it('moves nothing before the rows have a height', () => {
    expect(wheelRows(120, 0, 0, 30)).toBe(0)
  })
})

describe('WheelRows', () => {
  it('carries part of a row to the next step', () => {
    const rows = new WheelRows()
    expect([0.4, 0.4, 0.4].map((r) => rows.take(r))).toEqual([0, 0, 1])
  })

  it('drops the carried part when the direction turns', () => {
    const rows = new WheelRows()
    rows.take(0.9)
    expect(rows.take(-0.5)).toBe(0)
    expect(rows.take(-0.5)).toBe(-1)
  })

  it('moves whole rows at once', () => {
    expect(new WheelRows().take(-6)).toBe(-6)
  })
})
