import { describe, expect, it } from 'vitest'
import { tabKeyData } from './tabKeys'

const key = (
  k: string,
  mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing', boolean>> = {},
) => tabKeyData({ key: k, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, ...mods })

describe('tabKeyData', () => {
  it('sends a typed character, a space included', () => {
    expect(key('p')).toBe('p')
    expect(key('P')).toBe('P')
    expect(key(' ')).toBe(' ')
  })

  it('sends Enter, Backspace and Delete as a terminal does, so they no longer activate or close the tab', () => {
    expect(key('Enter')).toBe('\r')
    expect(key('Backspace')).toBe('\x7f')
    expect(key('Delete')).toBe('\x1b[3~')
  })

  it('leaves shortcuts, composition and the tab-list keys to the tab and the app', () => {
    expect(key('p', { ctrlKey: true })).toBeUndefined()
    expect(key('p', { metaKey: true })).toBeUndefined()
    expect(key('p', { altKey: true })).toBeUndefined()
    expect(key('a', { isComposing: true })).toBeUndefined()
    for (const k of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab', 'Escape', 'Shift'])
      expect(key(k)).toBeUndefined()
  })
})
