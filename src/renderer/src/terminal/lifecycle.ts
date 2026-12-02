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

/** A tab's program: starting, running, ended, or never started, with what the pane says about it. */
export interface TerminalStatus {
  state: 'starting' | 'running' | 'exited' | 'failed'
  exit?: ExitInfo
  failure?: StartFailure
  /** A muted line beside a running terminal. */
  notice?: 'conversation-lost' | 'held-elsewhere'
  /** Why Claude Code's settings keep Blueprint's hooks from running: a second muted line. */
  hooksBlocked?: string
}

/** One open tab's state. */
export interface TabState {
  terminal: TerminalStatus
  /** A Claude session's status: Idle, Working or Needs you. Set only while its program runs. */
  claude?: ClaudeStatus
}

/** Why closing a tab asks first: a Claude session that works or waits, or a shell that runs a program. */
export type BusyReason = { kind: 'working' } | { kind: 'waiting' } | { kind: 'program'; program: string }

/** Every open terminal tab's state, which only the tabs' lifecycles write. */
export const useTabs = create<{ tabs: Record<string, TabState> }>(() => ({ tabs: {} }))

/** Each Claude session's status, by tab: none for a shell or a program that is not running. */
export function claudeStatuses(tabs: Record<string, TabState>): Record<string, ClaudeStatus | undefined> {
  return Object.fromEntries(Object.entries(tabs).map(([id, tab]) => [id, tab.claude]))
}

/** What a tab's lifecycle asks of main. */
export type TabBridge = Pick<
  BlueprintApi,
  'startTerminal' | 'stopTerminal' | 'foregroundProgram' | 'resize' | 'onExit'
>

/** What a tab's lifecycle asks of its terminal view. */
export interface TabView {
  /** Fits the terminal to its pane, and gives its size. */
  fit(): { cols: number; rows: number }
  size(): { cols: number; rows: number }
  /** Moves below the old output, before a restart. */
  newLine(): void
  /** The lines the screen shows. */
  screen(): string[]
  focus(): void
  /** Ends the view for good. */
  dispose(): void
}

/**
 * One terminal tab's life: it starts and restarts its program, keeps the conversation to resume until a
 * start succeeds, holds the terminal's state and the Claude status, says whether closing should ask, and
 * closes. It lives outside React, so remounting a panel never starts a second program.
 */
export class TabLifecycle {
  private view: TabView | undefined
  private started = false
  private closed = false
  /** The saved conversation the first start asks to continue; once a start succeeds, none is. */
  private resume: SavedConversation | undefined
  /** Whether the screen shows a question Claude Code asks before any hook can fire. */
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

  /** Shows the tab in a view, and starts its program the first time. */
  attach(view: TabView): void {
    this.view = view
    if (this.started || this.closed) return
    this.started = true
    void this.start()
  }

  /** Starts the program again in the same tab, below the old output. */
  async restart(): Promise<void> {
    if (this.closed || !this.view) return
    this.view.newLine()
    await this.start()
  }

  /** Folds a signal from Claude Code's hooks into the status; one before the program runs is ignored. */
  signal(signal: StatusSignal): void {
    const tab = this.state()
    if (this.closed || tab?.claude === undefined) return
    const next = nextStatus(tab.claude, signal)
    if (next !== tab.claude) this.write({ ...tab, claude: next })
  }

  /** The Developer pressed a key in the terminal: it answers a question. */
  typed(): void {
    this.signal({ kind: 'typed' })
  }

  /**
   * Marks Needs you while Claude Code asks to trust the Folder or to sign in, and Idle once the question is
   * gone: no hook tells either. A session that is not running yet is checked again when its start lands.
   */
  checkScreen(): void {
    if (this.closed || !this.view || this.state()?.claude === undefined) return
    const asking = asksBeforeHooks(this.view.screen())
    if (asking === this.asking) return
    this.asking = asking
    this.signal({ kind: asking ? 'asks' : 'stop' })
  }

  /** Hides one of a running terminal's muted lines. */
  dismiss(which: 'notice' | 'hooksBlocked'): void {
    const tab = this.state()
    if (tab) this.write({ ...tab, terminal: { ...tab.terminal, [which]: undefined } })
  }

  /** Why closing the tab should ask first, or null when it closes at once. */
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

  /** Ends the tab: its view, its program and its state. */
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

/** The tab's lifecycle, made the first time with the conversation it resumes. */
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
