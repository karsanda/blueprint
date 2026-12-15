import { describe, expect, it } from 'vitest'
import { nextWaiting, type Waiting } from './waiting'

const a: Waiting = { folder: 'one', tabId: 'claude-2', since: 300 }
const b: Waiting = { folder: 'two', tabId: 'claude-1', since: 100 }
const c: Waiting = { folder: 'one', tabId: 'claude-1', since: 200 }

describe('nextWaiting', () => {
  it('goes to the session that has waited longest', () => {
    expect(nextWaiting([a, b, c], null)).toBe(b)
    expect(nextWaiting([a, b, c], { folder: 'one', tabId: 'shell-1' })).toBe(b)
  })

  it('goes on to the session that began to wait next', () => {
    expect(nextWaiting([a, b, c], { folder: 'two', tabId: 'claude-1' })).toBe(c)
    expect(nextWaiting([a, b, c], { folder: 'one', tabId: 'claude-1' })).toBe(a)
  })

  it('goes back to the longest wait after the newest', () => {
    expect(nextWaiting([a, b, c], { folder: 'one', tabId: 'claude-2' })).toBe(b)
  })

  it('tells tabs of the same id in two Folders apart', () => {
    expect(nextWaiting([b, c], { folder: 'one', tabId: 'claude-1' })).toBe(b)
  })

  it('stays on the only waiting session', () => {
    expect(nextWaiting([a], { folder: 'one', tabId: 'claude-2' })).toBe(a)
  })

  it('finds nothing when no session waits', () => {
    expect(nextWaiting([], null)).toBeUndefined()
  })
})
