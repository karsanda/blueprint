import { create } from 'zustand'
import type {
  BlueprintApi,
  ClaudeStatus,
  ExitInfo,
  SavedConversation,
  StartFailure,
  StatusSignal,
  TerminalKind,
} from '../../../shared/api'
import { nextStatus } from '../../../shared/status'
import { asksBeforeHooks } from '../status/screen'

export interface TerminalStatus {
  state: 'starting' | 'running' | 'exited' | 'failed'
  exit?: ExitInfo
  failure?: StartFailure
  notice?: 'conversation-lost' | 'held-elsewhere'
  hooksBlocked?: string
}

export interface TabState {
  terminal: TerminalStatus
  /** Set only while its program runs. */
  claude?: ClaudeStatus
}

export type BusyReason = { kind: 'working' } | { kind: 'waiting' } | { kind: 'program'; program: string }

/** Written only by the tabs' lifecycles. */
export const useTabs = create<{ tabs: Record<string, TabState> }>(() => ({ tabs: {} }))

export function claudeStatuses(tabs: Record<string, TabState>): Record<string, ClaudeStatus | undefined> {
  return Object.fromEntries(Object.entries(tabs).map(([id, tab]) => [id, tab.claude]))
}

export type TabBridge = Pick<
  BlueprintApi,
  'startTerminal' | 'stopTerminal' | 'foregroundProgram' | 'resize' | 'onExit'
>

export interface TabView {
  fit(): { cols: number; rows: number }
  size(): { cols: number; rows: number }
  newLine(): void
  screen(): string[]
  focus(): void
  dispose(): void
}

/** Lives outside React, so remounting a panel never starts a second program. */
export class TabLifecycle {
  private view: TabView | undefined
  private started = false
  private closed = false
  private resume: SavedConversation | undefined
  private asking = false
  private readonly offExit: () => void

  constructor(
    readonly tabId: string,
    readonly kind: TerminalKind,
    resume: SavedConversation | undefined,
    private readonly bridge: TabBridge,
  ) {
    this.resume = resume
    this.offExit = bridge.onExit(tabId, (exit) => this.write({ terminal: { state: 'exited', exit } }))
  }

  attach(view: TabView): void {
    this.view = view
    if (this.started || this.closed) return
    this.started = true
    void this.start()
  }

  async restart(): Promise<void> {
    if (this.closed || !this.view) return
    this.view.newLine()
    await this.start()
  }

  signal(signal: StatusSignal): void {
    const tab = this.state()
    if (this.closed || tab?.claude === undefined) return
    const next = nextStatus(tab.claude, signal)
    if (next !== tab.claude) this.write({ ...tab, claude: next })
  }

  typed(): void {
    this.signal({ kind: 'typed' })
  }

  /** Claude Code's trust and sign-in questions fire no hook, so the screen is read for them. */
  checkScreen(): void {
    if (this.closed || !this.view || this.state()?.claude === undefined) return
    const asking = asksBeforeHooks(this.view.screen())
    if (asking === this.asking) return
    this.asking = asking
    this.signal({ kind: asking ? 'asks' : 'stop' })
  }

  dismiss(which: 'notice' | 'hooksBlocked'): void {
    const tab = this.state()
    if (tab) this.write({ ...tab, terminal: { ...tab.terminal, [which]: undefined } })
  }

  async busy(): Promise<BusyReason | null> {
    const tab = this.state()
    if (this.kind === 'claude') {
      if (tab?.claude === 'working') return { kind: 'working' }
      return tab?.claude === 'needs-you' ? { kind: 'waiting' } : null
    }
    const state = tab?.terminal.state
    if (state === 'exited' || state === 'failed') return null
    const program = await this.bridge.foregroundProgram(this.tabId).catch(() => null)
    return program ? { kind: 'program', program } : null
  }

  focus(): void {
    this.view?.focus()
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.offExit()
    this.view?.dispose()
    this.bridge.stopTerminal(this.tabId)
    useTabs.setState((s) => {
      const { [this.tabId]: _gone, ...tabs } = s.tabs
      return { tabs }
    })
    if (lifecycles.get(this.tabId) === this) lifecycles.delete(this.tabId)
  }

  private async start(): Promise<void> {
    const view = this.view
    if (!view) return
    this.write({ terminal: { state: 'starting' } })
    const { cols, rows } = view.fit()
    // The conversation stays until a start succeeds, so Restart after a failed first start still resumes it.
    const resume = this.resume
    const result = await this.bridge.startTerminal({
      tabId: this.tabId,
      kind: this.kind,
      cols,
      rows,
      ...(resume ? { resume } : {}),
    })
    // The tab was closed while its program was starting.
    if (this.closed) return
    if (!result.ok) {
      this.write({ terminal: { state: 'failed', failure: result.failure } })
      return
    }
    this.resume = undefined
    this.write({
      terminal: {
        state: 'running',
        ...(resume && result.resumed === false
          ? { notice: result.heldElsewhere ? 'held-elsewhere' : 'conversation-lost' }
          : {}),
        ...(result.hooksBlocked ? { hooksBlocked: result.hooksBlocked } : {}),
      },
      ...(this.kind === 'claude' ? { claude: 'idle' } : {}),
    })
    if (this.kind === 'claude') {
      // A question drawn while the start was still answering found no status to mark.
      this.asking = false
      this.checkScreen()
    }
    // The pane may have changed size while the program was starting.
    const now = view.size()
    if (now.cols !== cols || now.rows !== rows) this.bridge.resize(this.tabId, now.cols, now.rows)
  }

  private state(): TabState | undefined {
    return useTabs.getState().tabs[this.tabId]
  }

  private write(tab: TabState): void {
    if (this.closed) return
    useTabs.setState((s) => ({ tabs: { ...s.tabs, [this.tabId]: tab } }))
  }
}

const lifecycles = new Map<string, TabLifecycle>()

export function lifecycleOf(
  tabId: string,
  kind: TerminalKind,
  resume?: SavedConversation,
  bridge: TabBridge = window.blueprint,
): TabLifecycle {
  let life = lifecycles.get(tabId)
  if (!life) {
    life = new TabLifecycle(tabId, kind, resume, bridge)
    lifecycles.set(tabId, life)
  }
  return life
}

export function findLifecycle(tabId: string): TabLifecycle | undefined {
  return lifecycles.get(tabId)
}
