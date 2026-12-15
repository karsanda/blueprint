import * as pty from 'node-pty'
import type { ExitInfo } from '../../shared/api'
import { e2eLog } from '../e2e'
import { log } from '../log'
import { foregroundProgram, foregroundProgramMac } from './foreground'
import type { SpawnSpec } from './spec'

export interface TerminalSink {
  data(tabId: string, data: string): void
  exit(tabId: string, exit: ExitInfo): void
}

export class TerminalManager {
  private readonly terminals = new Map<string, pty.IPty>()
  private readonly sink: TerminalSink
  private closed = false

  /** `folder` names the terminals' Folder in the log. */
  constructor(
    sink: TerminalSink,
    private readonly folder = '',
  ) {
    this.sink = sink
  }

  /** Throws once closed: a start still in flight, such as Claude's, must not outlive Blueprint. */
  start(tabId: string, spec: SpawnSpec, cols: number, rows: number): number {
    if (this.closed) throw new Error('Blueprint is quitting.')
    this.kill(tabId)
    const term = pty.spawn(spec.file, spec.args, {
      name: 'xterm-256color',
      cols: clampSize(cols),
      rows: clampSize(rows),
      cwd: spec.cwd,
      env: spec.env,
    })
    this.terminals.set(tabId, term)
    term.onData((data) => {
      if (this.terminals.get(tabId) === term) this.sink.data(tabId, data)
    })
    term.onExit(({ exitCode, signal }) => {
      if (this.terminals.get(tabId) !== term) return
      this.terminals.delete(tabId)
      log('info', `${this.folder}: ${tabId} exited, code ${exitCode}${signal ? `, signal ${signal}` : ''}`)
      this.sink.exit(tabId, signal ? { exitCode, signal } : { exitCode })
    })
    e2eLog(`terminal ${tabId} started, pid ${term.pid}`)
    log('info', `${this.folder}: ${tabId} started, ${spec.file}, pid ${term.pid}`)
    return term.pid
  }

  write(tabId: string, data: string): void {
    this.terminals.get(tabId)?.write(data)
  }

  resize(tabId: string, cols: number, rows: number): void {
    this.terminals.get(tabId)?.resize(clampSize(cols), clampSize(rows))
  }

  async foreground(tabId: string): Promise<string | null> {
    const term = this.terminals.get(tabId)
    if (!term) return null
    return process.platform === 'darwin' ? foregroundProgramMac(term.pid) : foregroundProgram(term.pid)
  }

  kill(tabId: string): void {
    const term = this.terminals.get(tabId)
    if (!term) return
    this.terminals.delete(tabId)
    term.kill()
  }

  killAll(): void {
    for (const tabId of this.terminals.keys()) this.kill(tabId)
  }

  close(): void {
    this.closed = true
    e2eLog(`closing ${this.terminals.size} terminals`)
    this.killAll()
  }
}

/** node-pty needs whole numbers of at least 2; a pane without a size yet proposes none. */
function clampSize(n: number): number {
  return Number.isFinite(n) ? Math.max(2, Math.floor(n)) : 2
}
