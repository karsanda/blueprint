import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Change, FileDiff, Overlap, ReviewRange, ReviewState, ReviewView } from '../../shared/api'
import { type HookInput, isCommandTool } from '../status/hooks'
import { isClaudeCodesOwnPrompt, pathInFolder, TouchLog } from './attribution'
import { GitTimeout, type GitProblem, type Snapshot, SnapshotStore } from './git'
import { forgetKept, type KeptSession, pruneKept, readKept, writeKept } from './kept'

const NO_GIT_MESSAGES: Record<GitProblem, string> = {
  'no-git': 'Review needs Git, and Git is not installed.',
  'not-a-repo': 'Review needs Git. This Folder is not a Git repository.',
}
const NOT_STARTED = 'Changes show here once Claude starts.'
const NO_PROMPT = 'No prompt yet. Changes show here after your first prompt.'
const GIT_FAILED = 'Review could not read this Folder with Git. It tries again shortly.'
const READING = 'Review is reading this Folder with Git.'
const LATE: Record<ReviewRange, string> = {
  turn: "Git read this Folder slowly, so Claude's first changes in this turn may be missing.",
  session: "Git read this Folder slowly, so Claude's first changes in this session may be missing.",
}
/** Under the 10 s timeout of Claude's hooks. */
const WAIT_MS = 8000
const EDIT_TOOLS = new Set(['Write', 'Edit', 'NotebookEdit'])

function realPath(path: string): string | undefined {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}

/** Claude Code runs in the Folder's real path, so a file is matched under both. A deleted file has none. */
function editedPaths(folder: string, folderReal: string | undefined, file: string): Set<string> {
  const paths = new Set<string>()
  for (const root of [folder, folderReal]) {
    for (const f of [file, realPath(resolve(folder, file))]) {
      const path = root === undefined || f === undefined ? null : pathInFolder(root, f)
      if (path !== null) paths.add(path)
    }
  }
  return paths
}

interface Base {
  tree?: string
  /** The store's order of the snapshot `tree` stands for: what Git wrote as HEAD moved since is carried in. */
  seq?: number
  failed: boolean
  late?: boolean
  done: Promise<unknown>
}

interface Session {
  tabId: string
  base?: Base
  turnBase?: Base
  start: number
  prompted: number
  before: Map<string, Promise<Snapshot>>
  conversation?: string
}

export class ReviewService {
  private readonly pollMs: number
  private readonly git: string
  private readonly waitMs: number
  private readonly timeoutMs: number | undefined
  private readonly openTimeoutMs: number | undefined
  private store: SnapshotStore | undefined
  private problem: GitProblem | undefined
  private unopened = false
  private reopening = false
  private folder: string | null = null
  private keptDir: string | undefined
  private folderReal: string | undefined
  private opening: Promise<void> = Promise.resolve()
  private readonly sessions = new Map<string, Session>()
  private shownKey: string | undefined
  private log = new TouchLog()
  private lastOverlaps = '[]'
  private latest: string | undefined
  private view: ReviewView = { range: 'turn', visible: false, tabId: null }
  private poll: ReturnType<typeof setInterval> | undefined
  private lastSent: string | undefined
  /** The paths of the Changes the page was last sent: the only files it may open or show. */
  private listed = new Set<string>()
  private refreshQueued = false
  private refreshing: Promise<void> | undefined
  private readonly lateStarts = new Set<string>()
  private generation = 0
  private closed = false
  private folderEpoch = 0

  constructor(
    private readonly runDir: string,
    private readonly send: (state: ReviewState) => void,
    private readonly sendOverlaps: (overlaps: Overlap[]) => void,
    opts: { pollMs?: number; git?: string; waitMs?: number; timeoutMs?: number; openTimeoutMs?: number } = {},
  ) {
    this.pollMs = opts.pollMs ?? 2000
    this.git = opts.git ?? 'git'
    this.waitMs = opts.waitMs ?? WAIT_MS
    this.timeoutMs = opts.timeoutMs
    this.openTimeoutMs = opts.openTimeoutMs
  }

  setFolder(folder: string | null, keptDir?: string): Promise<void> {
    const open = this.opening.then(() => this.open(folder, keptDir))
    this.opening = open
    return open
  }

  private async open(folder: string | null, keptDir: string | undefined): Promise<void> {
    this.folderEpoch++
    // A refresh still running for the earlier Folder sends nothing.
    this.generation++
    this.folder = folder
    this.keptDir = folder === null ? undefined : keptDir
    this.folderReal = folder === null ? undefined : realPath(folder)
    this.store = undefined
    this.problem = undefined
    this.unopened = false
    this.latest = undefined
    this.sessions.clear()
    this.shownKey = undefined
    this.log = new TouchLog()
    this.sendOverlapsIfChanged()
    await this.openStore()
    // A slow Git holds back neither the window nor Claude's start.
    this.background(() => this.refresh())
  }

  private async openStore(): Promise<void> {
    const folder = this.folder
    if (folder === null) return
    try {
      const kept = this.keptDir
      if (kept) pruneKept(kept, Date.now())
      const hash = createHash('sha256').update(folder).digest('hex').slice(0, 16)
      const opened = await SnapshotStore.open(folder, kept ?? join(this.runDir, hash), {
        git: this.git,
        timeoutMs: this.timeoutMs,
        openTimeoutMs: this.openTimeoutMs,
        keep: kept !== undefined,
      })
      this.unopened = false
      if (opened instanceof SnapshotStore) this.store = opened
      else this.problem = opened.problem
    } catch (error) {
      this.warn('open the review store', error)
      this.unopened = error instanceof GitTimeout
      if (!this.unopened) this.problem = 'not-a-repo'
    }
  }

  private reopen(): void {
    if (this.reopening) return
    this.reopening = true
    const epoch = this.folderEpoch
    const reopened = this.opening.then(async () => {
      if (epoch === this.folderEpoch && this.unopened) await this.openStore()
    })
    this.opening = reopened
    this.background(async () => {
      try {
        await reopened
      } finally {
        this.reopening = false
      }
      if (epoch === this.folderEpoch && this.store) await this.refresh()
    })
  }

  async startSession(tabId: string, startKey: string, resume?: string): Promise<void> {
    // The session base comes before Claude's first edit, unless Git takes longer than the wait.
    if (!(await this.hold(this.begin(tabId, startKey, resume), 'take the session base', true))) {
      // The base may not exist yet, while the store still opens: begin marks it then.
      const base = this.sessions.get(startKey)?.base
      if (base) base.late = true
      else this.lateStarts.add(startKey)
    }
    // The refresh need not hold Claude back.
    this.background(() => this.refresh(true))
  }

  private async begin(tabId: string, startKey: string, resume?: string): Promise<unknown> {
    let opening: Promise<void>
    let kept: KeptSession | undefined
    do {
      opening = this.opening
      await opening
      kept = resume === undefined ? undefined : await this.takeKept(resume)
    } while (opening !== this.opening)
    for (const [key, session] of this.sessions) {
      if (session.tabId !== tabId) continue
      // A start that does not go on with the tab's conversation ends it for good.
      if (session.conversation !== undefined && session.conversation !== resume)
        this.forget(session.conversation)
      this.sessions.delete(key)
    }
    const start = this.log.mark()
    if (kept) this.log.touchAll(kept.touched, tabId)
    // Registered at once, so its hooks count while the base is read.
    const session: Session = {
      tabId,
      // A kept base comes from an earlier run: everything Git wrote in this one is after it.
      base: kept
        ? { tree: kept.base, seq: 0, failed: false, done: Promise.resolve() }
        : this.takeBase(startKey),
      start,
      prompted: this.log.mark(),
      before: new Map(),
      conversation: resume,
    }
    this.sessions.set(startKey, session)
    session.base?.done.then(
      () => this.persist(session),
      () => undefined,
    )
    this.shownKey = startKey
    this.sendOverlapsIfChanged()
    if (this.view.tabId === tabId) this.background(() => this.refresh(true))
    return session.base?.done
  }

  async hook(startKey: string, e: HookInput): Promise<void> {
    try {
      const session = this.sessions.get(startKey)
      const folder = this.folder
      if (!session || folder === null) return
      const store = this.store
      const folderReal = this.folderReal
      if (e.hook_event_name === 'UserPromptSubmit') {
        // `/clear` changes the conversation; the kept session follows it.
        if (e.session_id && session.conversation !== e.session_id) {
          if (session.conversation !== undefined) this.forget(session.conversation)
          session.conversation = e.session_id
          this.persist(session)
        }
        if (e.prompt !== undefined && isClaudeCodesOwnPrompt(e.prompt)) return
        // Marked before the base is read, so touches meanwhile count for this turn.
        session.prompted = this.log.mark()
        const turnBase = this.takeBase()
        session.turnBase = turnBase
        if (turnBase && !(await this.hold(turnBase.done, 'take the turn base', true))) turnBase.late = true
        this.background(() => this.refresh())
      } else if (e.hook_event_name === 'PreToolUse' && isCommandTool(e.tool_name) && e.tool_use_id) {
        if (!store) return
        const before = this.snapshot(store)
        session.before.set(e.tool_use_id, before)
        await this.hold(before, 'take the snapshot before a command', false)
      } else if (
        e.hook_event_name === 'PostToolUse' ||
        (e.hook_event_name === 'PostToolUseFailure' && isCommandTool(e.tool_name))
      ) {
        if (e.tool_name && EDIT_TOOLS.has(e.tool_name) && e.file_path) {
          for (const path of editedPaths(folder, folderReal, e.file_path)) this.touch(path, session.tabId)
        }
        const before = e.tool_use_id ? session.before.get(e.tool_use_id) : undefined
        if (isCommandTool(e.tool_name) && e.tool_use_id) session.before.delete(e.tool_use_id)
        // Queued now, behind the snapshot before the command, which may still be running.
        const after = store && isCommandTool(e.tool_name) && before ? this.snapshot(store) : undefined
        this.background(async () => {
          try {
            if (store && before && after) {
              const [from, to] = await Promise.all([before, after])
              // A pull in the command wrote files Claude did not change.
              const changes = await store.changes((await store.carry(from.tree, from.seq)).tree, to.tree)
              this.log.touchAll(
                changes.map((c) => c.path),
                session.tabId,
              )
              this.persistTab(session.tabId)
              this.sendOverlapsIfChanged()
            }
          } finally {
            await this.refresh()
          }
        })
      } else if (e.hook_event_name === 'Stop') {
        this.background(() => this.refresh())
      }
    } catch (error) {
      this.warn('handle a hook', error)
    }
  }

  endSession(tabId: string): void {
    for (const [key, session] of this.sessions) {
      if (session.tabId !== tabId) continue
      if (session.conversation !== undefined) this.forget(session.conversation)
      this.sessions.delete(key)
    }
    if (this.shownKey !== undefined && !this.sessions.has(this.shownKey)) {
      this.shownKey = [...this.sessions.keys()].pop()
    }
    this.sendOverlapsIfChanged()
    this.background(() => this.refresh(true))
  }

  private touch(path: string, tabId: string): void {
    this.log.touch(path, tabId)
    this.persistTab(tabId)
    this.sendOverlapsIfChanged()
  }

  private async takeKept(id: string): Promise<KeptSession | undefined> {
    const kept = this.keptDir === undefined ? undefined : readKept(this.keptDir, id)
    if (!kept || !this.store) return undefined
    try {
      return (await this.store.has(kept.base)) ? kept : undefined
    } catch {
      return undefined
    }
  }

  private persist(session: Session): void {
    const tree = session.base?.tree
    if (!this.keptDir || session.conversation === undefined || tree === undefined) return
    if (![...this.sessions.values()].includes(session)) return
    try {
      writeKept(this.keptDir, session.conversation, {
        base: tree,
        touched: this.log.pathsBy(session.tabId, session.start),
      })
    } catch (error) {
      this.warn('keep a session for a reopen', error)
    }
  }

  private persistTab(tabId: string): void {
    for (const session of this.sessions.values()) if (session.tabId === tabId) this.persist(session)
  }

  private forget(conversation: string): void {
    if (!this.keptDir) return
    try {
      forgetKept(this.keptDir, conversation)
    } catch (error) {
      this.warn('forget a kept session', error)
    }
  }

  clearOverlap(tabId: string): void {
    const overlap = this.log.overlaps(this.openRanges()).find((o) => o.tabId === tabId)
    if (overlap) this.log.clearOverlaps(tabId, overlap.others)
    this.sendOverlapsIfChanged()
  }

  private openRanges(): { tabId: string; since: number }[] {
    return [...this.sessions.values()].map((s) => ({ tabId: s.tabId, since: s.start }))
  }

  private sendOverlapsIfChanged(): void {
    const overlaps = this.log.overlaps(this.openRanges())
    const text = JSON.stringify(overlaps)
    if (text === this.lastOverlaps) return
    this.lastOverlaps = text
    this.sendOverlaps(overlaps)
  }

  private shown(): Session | undefined {
    const tabId = this.view.tabId
    if (tabId !== null) {
      for (const session of this.sessions.values()) if (session.tabId === tabId) return session
    }
    return this.shownKey ? this.sessions.get(this.shownKey) : undefined
  }

  private rangeStart(session: Session): number {
    return this.view.range === 'turn' ? session.prompted : session.start
  }

  setView(view: ReviewView): void {
    this.view = view
    this.lastSent = undefined
    clearInterval(this.poll)
    this.poll = undefined
    if (view.visible && !this.closed) {
      this.poll = setInterval(() => this.background(() => this.refresh()), this.pollMs)
      this.poll.unref()
    }
    this.background(() => this.refresh(true))
  }

  /** While a snapshot runs, refresh again after it: it may have read the Folder before the latest change. */
  async refresh(force = false): Promise<void> {
    if (this.closed) return
    if (this.unopened) this.reopen()
    if (this.reading()) {
      // A refresh still running from before the base was taken sends nothing.
      await this.publish({ kind: 'waiting', message: READING }, ++this.generation, force)
      return
    }
    const busy = this.store?.busy ?? false
    // A refresh that starts drops the state an earlier one still builds. Refreshes that come faster than a slow
    // Folder lists its Changes would then never show one, so they wait for the refresh before them.
    if ((busy || this.refreshing) && !force) {
      this.refreshWhenIdle()
      return
    }
    const generation = busy ? this.generation : ++this.generation
    const run = this.refreshNow(busy, generation, force)
    if (busy) return run
    this.refreshing = run
    const done = (): void => {
      if (this.refreshing === run) this.refreshing = undefined
    }
    run.then(done, done)
    return run
  }

  private async refreshNow(busy: boolean, generation: number, force: boolean): Promise<void> {
    let state: ReviewState
    try {
      if (this.store && !busy) await this.snapshot(this.store)
      state = await this.build(this.latest)
    } catch (error) {
      this.warn('refresh the review', error)
      state = { kind: 'waiting', message: GIT_FAILED }
    }
    await this.publish(state, generation, force)
  }

  /** The file of a Change the page names (#126): one in the list it was sent, and inside the Folder. */
  fileOf(path: string): string | undefined {
    const folder = this.folder
    if (folder === null || !this.listed.has(path) || pathInFolder(folder, path) !== path) return undefined
    return resolve(folder, path)
  }

  async diff(path: string): Promise<FileDiff> {
    try {
      const session = this.shown()
      const shown = session && this.baseOf(session)
      const base = session && shown && (await this.carried(session, shown))
      const latest = this.latest
      if (!this.store || !session || !base || !latest) return { kind: 'none' }
      const change = (await this.store.changes(base, latest)).find((c) => c.path === path)
      if (!change) return { kind: 'none' }
      if (change.binary) return { kind: 'binary' }
      const patch = await this.store.diff(base, latest, path)
      return {
        kind: 'text',
        patch,
        byClaude: this.log.by(path, this.rangeStart(session)).length > 0,
      }
    } catch (error) {
      this.warn('read a difference', error)
      return { kind: 'none' }
    }
  }

  close(): void {
    this.closed = true
    clearInterval(this.poll)
    this.poll = undefined
  }

  idle(): Promise<void> {
    return this.store?.idle() ?? Promise.resolve()
  }

  private baseOf(session: Session): Base | undefined {
    return this.view.range === 'turn' ? session.turnBase : session.base
  }

  private reading(): boolean {
    const session = this.shown()
    const base = session && this.baseOf(session)
    return base !== undefined && !base.failed && base.tree === undefined
  }

  /** Carries the base past what Git wrote since it was taken, and keeps a session base that moved. */
  private async carried(session: Session, base: Base): Promise<string | undefined> {
    const { tree, seq } = base
    if (!this.store || tree === undefined) return tree
    const moved = await this.store.carry(tree, seq ?? 0)
    // A refill or another carry may have changed the base meanwhile; it then stands.
    if (base.tree === tree && base.seq === seq) {
      base.tree = moved.tree
      base.seq = moved.seq
      if (moved.tree !== tree && base === session.base) this.persist(session)
    }
    return moved.tree
  }

  private takeBase(startKey?: string): Base | undefined {
    const late = startKey !== undefined && this.lateStarts.delete(startKey)
    const store = this.store
    if (!store) return this.unopened ? { failed: true, done: Promise.resolve(), late } : undefined
    const done = this.snapshot(store)
    const base: Base = { failed: false, done, late }
    done.then(
      ({ tree, seq }) => {
        base.tree = tree
        base.seq = seq
      },
      () => {
        base.failed = true
      },
    )
    return base
  }

  /** Snapshots run in order, so a successful one is the latest tree and fills every failed base. */
  private snapshot(store: SnapshotStore): Promise<Snapshot> {
    const epoch = this.folderEpoch
    const taken = store.take()
    taken.then(
      ({ tree, seq }) => {
        if (epoch !== this.folderEpoch) return
        this.latest = tree
        for (const session of this.sessions.values()) {
          for (const base of [session.base, session.turnBase]) {
            if (!base?.failed) continue
            base.failed = false
            base.tree = tree
            base.seq = seq
          }
        }
      },
      () => {},
    )
    return taken
  }

  /** Waits at most `waitMs`, so a slow Git holds back neither Claude's start nor a hook's reply. */
  private async hold(work: Promise<unknown>, what: string, refreshLate: boolean): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const waited = new Promise<boolean>((done) => {
      timer = setTimeout(done, this.waitMs, false)
    })
    try {
      if (await Promise.race([work.then(() => true), waited])) return true
    } catch (error) {
      // A failed snapshot is no late one: the review says Git failed instead.
      this.warn(what, error)
      return true
    } finally {
      clearTimeout(timer)
    }
    if (!refreshLate) return false
    this.background(async () => {
      try {
        await work
      } catch (error) {
        this.warn(what, error)
      }
      await this.refresh()
    })
    return false
  }

  private async build(tree: string | undefined): Promise<ReviewState> {
    if (this.problem) return { kind: 'no-git', message: NO_GIT_MESSAGES[this.problem] }
    if (this.unopened) return { kind: 'waiting', message: GIT_FAILED }
    const session = this.shown()
    if (!this.store || !session || !session.base) return { kind: 'waiting', message: NOT_STARTED }
    const { range } = this.view
    const base = this.baseOf(session)
    if (!base) return { kind: 'waiting', message: NO_PROMPT }
    if (base.failed) return { kind: 'waiting', message: GIT_FAILED }
    if (base.tree === undefined) return { kind: 'waiting', message: READING }
    if (!tree) return { kind: 'waiting', message: NOT_STARTED }
    // Both, so a reopen keeps This session past a pull the Developer viewed only This turn across.
    const [, from] = await Promise.all([
      session.base === base ? undefined : this.carried(session, session.base),
      this.carried(session, base),
    ])
    if (from === undefined) return { kind: 'waiting', message: READING }
    const changes: Change[] = (await this.store.changes(from, tree)).map((c) => ({
      ...c,
      by: this.log.by(c.path, this.rangeStart(session)),
    }))
    return { kind: 'changes', range, changes, ...(base.late && { note: LATE[range] }) }
  }

  private async publish(state: ReviewState, generation: number, force: boolean): Promise<void> {
    if (this.closed || generation !== this.generation) return
    const text = JSON.stringify(state)
    if (!force && text === this.lastSent) return
    this.lastSent = text
    this.listed = new Set(state.kind === 'changes' ? state.changes.map((c) => c.path) : [])
    this.send(state)
  }

  private refreshWhenIdle(): void {
    if (this.refreshQueued) return
    const store = this.store
    this.refreshQueued = true
    this.background(async () => {
      await store?.idle()
      await this.refreshing
      this.refreshQueued = false
      await this.refresh()
    })
  }

  private background(task: () => Promise<void>): void {
    task().catch((error: unknown) => this.warn('run background review work', error))
  }

  private warn(what: string, error: unknown): void {
    if (!this.closed) console.warn(`Review could not ${what}:`, error)
  }
}
