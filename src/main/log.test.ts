import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { log, logLine, logName, openLog, staleLogs } from './log'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('logName', () => {
  it('sorts by when the launch began, and names its process', () => {
    expect(logName(new Date('2026-12-15T08:45:56.123Z'), 4242)).toBe(
      'blueprint-2026-12-15T08-45-56-123Z-4242.log',
    )
    const names = ['2026-12-15T10:00:00.000Z', '2026-12-09T23:59:59.999Z'].map((t) => logName(new Date(t), 1))
    expect(names.toSorted()).toEqual(names.toReversed())
  })
})

/** A log name for a launch on that day of December 2026. */
const at = (day: number): string => logName(new Date(Date.UTC(2026, 11, day)), 7)

describe('staleLogs', () => {
  it('leaves room for the next log: the oldest go first', () => {
    expect(staleLogs([at(3), at(1), at(2)], 3)).toEqual([at(1)])
    expect(staleLogs([at(1)], 3)).toEqual([])
  })

  it('leaves other files alone', () => {
    expect(staleLogs(['notes.txt', 'blueprint.log', at(1)], 1)).toEqual([at(1)])
  })
})

describe('logLine', () => {
  it('stamps the time and level, and indents the lines after the first', () => {
    const now = new Date('2026-12-15T08:45:56.123Z')
    expect(logLine(now, 'warn', 'Review could not refresh:\nError: boom\n    at x\n')).toBe(
      '2026-12-15T08:45:56.123Z WARN  Review could not refresh:\n    Error: boom\n        at x\n',
    )
  })
})

describe('openLog', () => {
  it('starts a log in a new folder, keeps the last few, and appends to it', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'bp-log-')), 'logs')
    dirs.push(dir)
    const days = [1, 2, 3, 4, 5].map((d) => new Date(Date.UTC(2026, 11, d)))
    for (const day of days) openLog(dir, day, 9, 3)
    writeFileSync(join(dir, 'other.txt'), '')
    const path = openLog(dir, new Date(Date.UTC(2026, 11, 6)), 9, 3)
    expect(readdirSync(dir).toSorted()).toEqual([
      logName(days[3], 9),
      logName(days[4], 9),
      logName(new Date(Date.UTC(2026, 11, 6)), 9),
      'other.txt',
    ])
    log('info', 'Folder %s opened', '/work/app')
    expect(readFileSync(path!, 'utf8')).toMatch(/ INFO  Folder \/work\/app opened\n$/)
  })
})
