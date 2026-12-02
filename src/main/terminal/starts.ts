import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type {
  SavedConversation,
  StartFailure,
  StartRequest,
  StartResult,
  StatusSignal,
} from '../../shared/api'
import type { NeedsYouNotifier } from '../notify'
import type { ReviewService } from '../review/service'
import { claudeSettingsFiles, hooksBlockedBy, managedSettingsDir } from '../status/blocked'
import type { HookInput } from '../status/hooks'
import { StatusRelay } from '../status/relay'
import type { TerminalManager } from './manager'
import { resumable } from './resume'
import { claudeSpec, type SpawnSpec, shellSpec } from './spec'

export interface TabStartsOptions {
  folder: string
  /**
   * Whether this Blueprint holds the Folder. Another one that opened it first keeps its conversations, so
   * this one resumes nothing.
   */
  holdsFolder: boolean
  manager: TerminalManager
  review: ReviewService
  notifier: Pick<NeedsYouNotifier, 'forget'>
  sendSignal: (tabId: string, signal: StatusSignal) => void
  /** Tells the renderer which conversation a Claude tab is in, or null for none yet. */
  sendConversation: (tabId: string, conversation: SavedConversation | null) => void
  /** Writes the Claude Code settings that carry Blueprint's hooks for one start, and returns the file. */
  hookSettingsFor: (startKey: string) => string
  /** The address Blueprint's hooks post to for one start. */
  hookUrlFor: (startKey: string) => string
  /** The environment programs start in. Defaults to Blueprint's own. */
  env?: NodeJS.ProcessEnv
  /** Where Claude Code's managed settings are. Defaults to this platform's place. */
  managedDir?: string
}

/**
 * The starts of one Folder's tabs: it spawns each tab's program, and for Claude gives each start a key, hook
 * settings and a review session. Hooks come back by that key, and go to the status and the review of the tab
 * whose current start made it. A tab's newer start, or its stop, retires the older key.
 */
export class TabStarts {
  private readonly keyByTab = new Map<string, string>()
  private readonly tabByKey = new Map<string, string>()
  private readonly relay: StatusRelay
  private readonly env: NodeJS.ProcessEnv
  private readonly managedDir: string

  constructor(private readonly o: TabStartsOptions) {
    this.relay = new StatusRelay(o.sendSignal, undefined, o.sendConversation)
    this.env = o.env ?? process.env
    this.managedDir = o.managedDir ?? managedSettingsDir(process.platform)
  }

  /** Whether a start key belongs to one of these tabs' current starts. */
  owns(startKey: string): boolean {
    return this.tabByKey.has(startKey)
  }

  async start(req: StartRequest): Promise<StartResult> {
    if (req.kind !== 'claude') return this.spawn(req, shellSpec(this.o.folder, this.env))
    const { folder, holdsFolder } = this.o
    // Only a conversation whose transcript is still on disk can be resumed; anything else starts a new one.
    // A Folder another Blueprint holds resumes nothing: that one already runs its conversations.
    const heldElsewhere = req.resume !== undefined && !holdsFolder
    const resume = !heldElsewhere && resumable(req.resume, existsSync) ? req.resume : undefined
    // The start key, not the session id, routes hooks to the tab: `/clear` changes the session id.
    const startKey = randomUUID()
    let spec: SpawnSpec | StartFailure
    try {
      spec = claudeSpec(
        folder,
        this.env,
        resume ? { resume: resume.sessionId } : { sessionId: randomUUID() },
        this.o.hookSettingsFor(startKey),
      )
    } catch (err) {
      return failed(err)
    }
    if ('reason' in spec) return { ok: false, failure: spec }
    this.retire(req.tabId)
    this.keyByTab.set(req.tabId, startKey)
    this.tabByKey.set(startKey, req.tabId)
    try {
      // The session base comes before Claude's first edit, unless Git takes longer than the 8-second wait.
      await this.o.review.startSession(req.tabId, startKey, resume?.sessionId)
    } catch (err) {
      // Claude is worth more than its review: start it without one.
      console.warn('Review could not start a session:', err)
    }
    // The tab may have closed (or started again) while the review was starting: spawn nothing for it.
    const current = this.keyByTab.get(req.tabId)
    if (current !== startKey) {
      if (current === undefined) this.o.review.endSession(req.tabId)
      return { ok: false, failure: { reason: 'spawn-failed', message: 'The tab was closed.' } }
    }
    const started = this.spawn(req, spec)
    if (!started.ok) return started
    this.o.sendConversation(
      req.tabId,
      resume ? { sessionId: resume.sessionId, transcript: resume.transcript } : null,
    )
    // Settings that stop the hooks leave the status and the review blind: the pane says why.
    const files = claudeSettingsFiles(folder, this.env, this.managedDir)
    const blocked = hooksBlockedBy(files, this.o.hookUrlFor(startKey))
    const hooks = blocked ? { hooksBlocked: blocked } : {}
    if (req.resume === undefined) return { ...started, ...hooks }
    return heldElsewhere
      ? { ...started, resumed: false, heldElsewhere: true, ...hooks }
      : { ...started, resumed: resume !== undefined, ...hooks }
  }

  /** Ends a closed tab's program, and forgets its start, its review session and its notification. */
  stop(tabId: string): void {
    this.o.manager.kill(tabId)
    this.retire(tabId)
    this.o.review.endSession(tabId)
    this.o.notifier.forget(tabId)
  }

  /**
   * Gives a hook to the status and the review of the tab whose current start made `startKey`. The status
   * goes first: the review may hold the reply while it takes a snapshot.
   */
  async hook(startKey: string, e: HookInput): Promise<void> {
    const tabId = this.tabByKey.get(startKey)
    if (tabId === undefined) return
    this.relay.hook(tabId, e)
    await this.o.review.hook(startKey, e)
  }

  close(): void {
    this.relay.close()
  }

  private spawn(req: StartRequest, spec: SpawnSpec): StartResult {
    try {
      return { ok: true, pid: this.o.manager.start(req.tabId, spec, req.cols, req.rows) }
    } catch (err) {
      return failed(err)
    }
  }

  /** Forgets the tab's current start key, and the transcript its start followed. */
  private retire(tabId: string): void {
    const key = this.keyByTab.get(tabId)
    if (key === undefined) return
    this.tabByKey.delete(key)
    this.keyByTab.delete(tabId)
    this.relay.forget(tabId)
  }
}

function failed(err: unknown): StartResult {
  return {
    ok: false,
    failure: { reason: 'spawn-failed', message: err instanceof Error ? err.message : String(err) },
  }
}
