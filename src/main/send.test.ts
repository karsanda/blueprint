import { describe, expect, it } from 'vitest'
import { sendTo } from './send'

/** A window as Electron leaves it once destroyed: reading its webContents throws. */
const destroyed = {
  isDestroyed: () => true,
  get webContents(): never {
    throw new TypeError('Object has been destroyed')
  },
}

describe('sendTo', () => {
  it('sends to an open window', () => {
    const sent: unknown[][] = []
    const win = {
      isDestroyed: () => false,
      webContents: { isDestroyed: () => false, send: (...a: unknown[]) => sent.push(a) },
    }
    sendTo(win, 'review:update', { kind: 'waiting' })
    expect(sent).toEqual([['review:update', { kind: 'waiting' }]])
  })

  it('drops what comes after the window closed, such as a refresh that ends late', () => {
    expect(() => sendTo(destroyed, 'review:update', { kind: 'waiting' })).not.toThrow()
    expect(() => sendTo(undefined, 'review:update', { kind: 'waiting' })).not.toThrow()
  })
})
