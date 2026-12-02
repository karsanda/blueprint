import { beforeEach, describe, expect, it } from 'vitest'
import type {
  ExitInfo,
  SavedConversation,
  StartRequest,
  StartResult,
  StatusSignal,
  TerminalKind,
} from '../../../shared/api'
import { findLifecycle, lifecycleOf, type TabBridge, TabLifecycle, type TabView, useTabs } from './lifecycle'

/** A start main has not answered yet: the test answers it. */
interface Pending {
  req: StartRequest
  answer(result: StartResult): Promise<void>
}

const noProgram = (): Promise<string | null> => Promise.resolve(null)

/** Main as one tab sees it: the test answers each start and ends the program. */
function fakeBridge() {
  const starts: Pending[] = []
  const stopped: string[] = []
  const resizes: [number, number][] = []
  const exits = new Map<string, (exit: ExitInfo) => void>()
  let foreground = noProgram
  const bridge: TabBridge = {
    startTerminal: (req) =>
      new Promise<StartResult>((resolve) => {
        starts.push({
          req,
          // Lets the lifecycle's own continuation run before the test goes on.
          answer: async (result) => {
            resolve(result)
            await new Promise((r) => setTimeout(r, 0))
          },
        })
      }),
    stopTerminal: (tabId) => stopped.push(tabId),
    foregroundProgram: () => foreground(),
    resize: (_tabId, cols, rows) => resizes.push([cols, rows]),
    onExit: (tabId, cb) => {
      exits.set(tabId, cb)
      return () => exits.delete(tabId)
    },
  }
  return {
    bridge,
    starts,
    stopped,
    resizes,
    /** The start main has yet to answer. */
    pending(i = starts.length - 1): Pending {
      const p = starts[i]
      if (!p) throw new Error(`No start ${i}`)
      return p
    },
    exit: (tabId: string, exit: ExitInfo) => exits.get(tabId)?.(exit),
    listening: (tabId: string) => exits.has(tabId),
    setForeground(f: () => Promise<string | null>) {
      foreground = f
    },
  }
}

/** The terminal view: its size, its screen and what the lifecycle asked of it. */
function fakeView(cols = 80, rows = 24) {
  const view = {
    cols,
    rows,
    lines: [] as string[],
    newLines: 0,
    focused: 0,
    disposed: false,
  }
  const tabView: TabView = {
    fit: () => ({ cols: view.cols, rows: view.rows }),
    size: () => ({ cols: view.cols, rows: view.rows }),
    newLine: () => view.newLines++,
    screen: () => view.lines,
    focus: () => view.focused++,
    dispose: () => {
      view.disposed = true
    },
  }
  return { view, tabView }
}

const RUNNING: StartResult = { ok: true, pid: 1 }
const SAVED: SavedConversation = { sessionId: 's', transcript: '/t/s.jsonl' }
const TRUST = [' Quick safety check: Is this a project you created or one you trust?']

function tab(kind: TerminalKind = 'claude', resume?: SavedConversation) {
  const main = fakeBridge()
  const tabId = `${kind}-1`
  const life = new TabLifecycle(tabId, kind, resume, main.bridge)
  const { view, tabView } = fakeView()
  const state = () => useTabs.getState().tabs[tabId]
  /** Starts the tab and answers its start. */
  const run = async (result: StartResult = RUNNING) => {
    life.attach(tabView)
    await main.pending().answer(result)
  }
  return { main, tabId, life, view, tabView, state, run }
}

beforeEach(() => useTabs.setState({ tabs: {} }))

describe('TabLifecycle', () => {
  describe('starting', () => {
    it("starts the program once, at the view's size, and runs it with a Claude status of Idle", async () => {
      const t = tab()
      t.life.attach(t.tabView)
      t.life.attach(t.tabView)
      expect(t.main.starts.map((s) => s.req)).toEqual([
        { tabId: 'claude-1', kind: 'claude', cols: 80, rows: 24 },
      ])
      expect(t.state()).toEqual({ terminal: { state: 'starting' } })
      await t.main.pending().answer(RUNNING)
      expect(t.state()).toEqual({ terminal: { state: 'running' }, claude: 'idle' })
    })

    it('a shell runs with no Claude status', async () => {
      const t = tab('shell')
      await t.run()
      expect(t.state()).toEqual({ terminal: { state: 'running' } })
    })

    it('tells main the new size when the pane resized while the program started', async () => {
      const t = tab()
      t.life.attach(t.tabView)
      t.view.cols = 100
      await t.main.pending().answer(RUNNING)
      expect(t.main.resizes).toEqual([[100, 24]])
    })

    it('says why a start failed', async () => {
      const t = tab()
      const failure = { reason: 'spawn-failed', message: 'no' } as const
      await t.run({ ok: false, failure })
      expect(t.state()).toEqual({ terminal: { state: 'failed', failure } })
    })

    it('says when the saved conversation is gone or another Blueprint holds the Folder, and why hooks are blocked', async () => {
      const lost = tab('claude', SAVED)
      await lost.run({ ok: true, pid: 1, resumed: false, hooksBlocked: 'disableAllHooks is on.' })
      expect(lost.state()?.terminal).toEqual({
        state: 'running',
        notice: 'conversation-lost',
        hooksBlocked: 'disableAllHooks is on.',
      })
      useTabs.setState({ tabs: {} })
      const held = tab('claude', SAVED)
      await held.run({ ok: true, pid: 1, resumed: false, heldElsewhere: true })
      expect(held.state()?.terminal).toEqual({ state: 'running', notice: 'held-elsewhere' })
    })

    it('hides a dismissed line and keeps the other', async () => {
      const t = tab('claude', SAVED)
      await t.run({ ok: true, pid: 1, resumed: false, hooksBlocked: 'blocked' })
      t.life.dismiss('notice')
      expect(t.state()?.terminal).toEqual({ state: 'running', hooksBlocked: 'blocked' })
    })
  })

  describe('resuming', () => {
    it('keeps the saved conversation until a start succeeds, then never resumes again', async () => {
      const t = tab('claude', SAVED)
      await t.run({ ok: false, failure: { reason: 'spawn-failed', message: 'no' } })
      const restarted = t.life.restart()
      await t.main.pending().answer({ ok: true, pid: 2, resumed: true })
      await restarted
      const again = t.life.restart()
      await t.main.pending().answer(RUNNING)
      await again
      expect(t.main.starts.map((s) => s.req.resume)).toEqual([SAVED, SAVED, undefined])
      expect(t.view.newLines).toBe(2)
    })
  })

  describe('closing', () => {
    it('a tab closed while its program starts keeps no state, and its view and program end', async () => {
      const t = tab()
      t.life.attach(t.tabView)
      t.life.close()
      await t.main.pending().answer(RUNNING)
      expect(t.state()).toBeUndefined()
      expect(t.main.stopped).toEqual(['claude-1'])
      expect(t.view.disposed).toBe(true)
      expect(t.main.listening('claude-1')).toBe(false)
    })

    it('forgets the tab once closed, and closing twice stops it once', async () => {
      const main = fakeBridge()
      const life = lifecycleOf('claude-7', 'claude', undefined, main.bridge)
      expect(lifecycleOf('claude-7', 'claude', undefined, main.bridge)).toBe(life)
      life.close()
      life.close()
      expect(findLifecycle('claude-7')).toBeUndefined()
      expect(main.stopped).toEqual(['claude-7'])
    })
  })

  describe('the Claude status', () => {
    it('ignores a signal before the program runs and after it exits', async () => {
      const t = tab()
      t.life.attach(t.tabView)
      t.life.signal({ kind: 'prompt' })
      t.life.typed()
      expect(t.state()?.claude).toBeUndefined()
      await t.main.pending().answer(RUNNING)
      t.life.signal({ kind: 'prompt' })
      expect(t.state()?.claude).toBe('working')
      t.main.exit('claude-1', { exitCode: 0 })
      expect(t.state()).toEqual({ terminal: { state: 'exited', exit: { exitCode: 0 } } })
      t.life.signal({ kind: 'prompt' } satisfies StatusSignal)
      expect(t.state()?.claude).toBeUndefined()
    })

    it('a key answers a question', async () => {
      const t = tab()
      await t.run()
      t.life.signal({ kind: 'asks' })
      t.life.typed()
      expect(t.state()?.claude).toBe('working')
    })

    it('needs you while the screen asks to trust the Folder, and is idle once it is answered', async () => {
      const t = tab()
      await t.run()
      t.view.lines = TRUST
      t.life.checkScreen()
      expect(t.state()?.claude).toBe('needs-you')
      t.view.lines = [' > ']
      t.life.checkScreen()
      expect(t.state()?.claude).toBe('idle')
    })

    it('sees a question drawn while the program was still starting once it runs', async () => {
      const t = tab()
      t.life.attach(t.tabView)
      t.view.lines = TRUST
      t.life.checkScreen()
      expect(t.state()?.claude).toBeUndefined()
      await t.main.pending().answer(RUNNING)
      expect(t.state()?.claude).toBe('needs-you')
    })
  })

  describe('busy', () => {
    it('a Claude session is busy while it works or waits for an answer', async () => {
      const t = tab()
      await t.run()
      expect(await t.life.busy()).toBeNull()
      t.life.signal({ kind: 'prompt' })
      expect(await t.life.busy()).toEqual({ kind: 'working' })
      t.life.signal({ kind: 'asks' })
      expect(await t.life.busy()).toEqual({ kind: 'waiting' })
    })

    it('a shell is busy while a program runs in it, and never once it ended', async () => {
      const t = tab('shell')
      await t.run()
      t.main.setForeground(() => Promise.resolve('vim'))
      expect(await t.life.busy()).toEqual({ kind: 'program', program: 'vim' })
      t.main.setForeground(() => Promise.reject(new Error('gone')))
      expect(await t.life.busy()).toBeNull()
      t.main.setForeground(() => Promise.resolve('vim'))
      t.main.exit('shell-1', { exitCode: 0 })
      expect(await t.life.busy()).toBeNull()
    })
  })

  it('puts the keyboard in its view', () => {
    const t = tab()
    t.life.attach(t.tabView)
    t.life.focus()
    expect(t.view.focused).toBe(1)
  })
})
