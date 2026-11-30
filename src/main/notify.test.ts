import { beforeEach, describe, expect, it, vi } from 'vitest'

const desktop = vi.hoisted(() => ({ open: new Set<string>() }))

vi.mock('electron', () => {
  class Notification {
    static isSupported = (): boolean => true
    constructor(private readonly options: { title: string }) {}
    on(): void {}
    show(): void {
      desktop.open.add(this.options.title)
    }
    close(): void {
      desktop.open.delete(this.options.title)
    }
  }
  class BrowserWindow {
    static getFocusedWindow = (): null => null
    focus(): void {}
  }
  return { BrowserWindow, Notification }
})

const { BrowserWindow } = await import('electron')
const { NeedsYouNotifier } = await import('./notify')

function notifier(): InstanceType<typeof NeedsYouNotifier> {
  return new NeedsYouNotifier(
    new BrowserWindow(),
    () => 'web',
    () => undefined,
  )
}

beforeEach(() => desktop.open.clear())

describe('NeedsYouNotifier', () => {
  it('closes the notification of a tab it forgets', () => {
    const n = notifier()
    n.notify('claude-1', 'Claude')
    n.notify('claude-2', 'Claude 2')
    n.forget('claude-1')
    expect([...desktop.open]).toEqual(['Needs you: Claude 2'])
  })

  it('closes every notification when it forgets them all', () => {
    const n = notifier()
    n.notify('claude-1', 'Claude')
    n.notify('claude-2', 'Claude 2')
    n.forgetAll()
    expect([...desktop.open]).toEqual([])
  })
})
