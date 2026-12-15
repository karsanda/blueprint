import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  app,
  type BrowserWindow,
  dialog,
  type WebContents,
  WebContentsView,
  type WebPreferences,
} from 'electron'
import type { ClaudeStatus, FolderArea, FolderKeyAction, FoldersState, WaitingTab } from '../../shared/api'
import { PUSHES, type PushArgs, type PushName } from '../../shared/channels'
import { folderLabel } from '../../shared/folders'
import { isDirectory } from '../folder'
import { guardFolderPage } from '../guard'
import type { IpcDeps, IpcRoutes } from '../ipc'
import { folderKey } from '../layout/store'
import { sendTo } from '../send'
import type { HookInput } from '../status/hooks'
import { FolderList } from './list'
import { nextWaiting } from './waiting'
import { type FolderRuntime, openRuntime, type RuntimeShared } from './runtime'
import { type FoldersFile, type FoldersPatch, withRecent } from './state'

/** How long closing waits for a Folder page's `beforeunload`, which saves its layout. */
const CLOSE_WAIT_MS = 3000

export interface FolderWindowOptions {
  problem?: string
  saved?: FoldersFile | null
  remember?: (patch: FoldersPatch) => void
  background?: string
}

export interface FolderHost {
  readonly id: string
  runtime: FolderRuntime
  view: WebContentsView
  popouts: Set<BrowserWindow>
}

export function pageWebPreferences(): WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
  }
}

export function devToolsKey(contents: WebContents): void {
  if (app.isPackaged) return
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') {
      contents.toggleDevTools()
      event.preventDefault()
    }
  })
}

export class FolderWindow implements IpcRoutes {
  readonly hosts = new FolderList<FolderHost>()
  private area: FolderArea | undefined
  /** Pages load once the area is known, so their terminals start at the size they keep. */
  private waitingForArea: (() => void)[] = []
  private readonly titles = new WeakMap<FolderHost, string>()
  private readonly opening = new Map<string, Promise<void>>()
  private readonly closingHosts = new WeakMap<FolderHost, Promise<void>>()
  /** Set only by the page itself: a crashed, unloaded or error page never answers a close request. */
  private readonly answering = new WeakSet<FolderHost>()
  private readonly statuses = new WeakMap<FolderHost, ClaudeStatus>()
  private readonly waiting = new WeakMap<FolderHost, WaitingTab[]>()
  private readonly hiddenPopouts = new WeakSet<BrowserWindow>()
  private closing: Promise<void> | undefined
  private picking = false
  private problem: string | undefined
  private sidebar: boolean
  private settings = false
  private background: string
  private recent: string[]
  /** Checked when the list changes, not in `state()`, which runs on every status change. */
  private recentThatExist: string[] = []
  private restoring = false
  private readonly remember: (patch: FoldersPatch) => void

  constructor(
    private readonly win: BrowserWindow,
    private readonly shared: RuntimeShared,
    private readonly pageUrl: (file: string) => string,
    options: FolderWindowOptions = {},
  ) {
    this.problem = options.problem
    this.sidebar = options.saved?.sidebar ?? true
    this.background = options.background ?? '#1d3a5f'
    this.recent = options.saved?.recent ?? []
    this.checkRecent()
    this.remember = options.remember ?? (() => undefined)
    // The title is the shown Folder's, never the shell page's.
    win.on('page-title-updated', (e) => e.preventDefault())
    // On focus Electron gives the keyboard to the shell page; the shown Folder should have it.
    win.on('focus', () => this.focusShown())
  }

  state(): FoldersState {
    const home = homedir()
    return {
      open: this.hosts.entries.map((h) => ({
        id: h.id,
        folder: h.runtime.folder,
        ...folderLabel(h.runtime.folder, home),
        status: this.statuses.get(h) ?? null,
      })),
      shown: this.hosts.shown?.id ?? null,
      recent: this.recentThatExist.map((folder) => ({ folder, ...folderLabel(folder, home) })),
      sidebar: this.sidebar,
      settings: this.settings,
      ...(this.problem === undefined ? {} : { problem: this.problem }),
    }
  }

  private hostOf(sender: WebContents): FolderHost | undefined {
    return this.hosts.entries.find((h) => h.view.webContents === sender)
  }

  depsFor(sender: WebContents): IpcDeps | undefined {
    return this.hostOf(sender)?.runtime.deps
  }

  isShell(sender: WebContents): boolean {
    return sender === this.win.webContents
  }

  async hook(startKey: string, e: HookInput): Promise<void> {
    await this.hosts.entries.find((h) => h.runtime.owns(startKey))?.runtime.hook(startKey, e)
  }

  refreshShownReview(): void {
    this.hosts.shown?.runtime.refreshReview()
  }

  /** Once the window closes, nothing opens: a Folder opened then would hold its lock past the quit. */
  add(folder: string): Promise<void> {
    if (this.closing) return Promise.resolve()
    const id = folderKey(folder)
    const host = this.hosts.find(id)
    const closing = host && this.closingHosts.get(host)
    // Retried after the close, so it sees whether the window began closing meanwhile.
    if (closing) return closing.then(() => this.add(folder))
    if (host) {
      this.show(id)
      return Promise.resolve()
    }
    const pending = this.opening.get(id)
    if (pending) return pending
    const opened = this.open(folder, id).finally(() => this.opening.delete(id))
    this.opening.set(id, opened)
    return opened
  }

  show(id: string): void {
    if (!this.hosts.show(id)) return
    this.settings = false
    this.rememberOpen()
    this.apply()
    this.refreshShownReview()
  }

  toFront(): void {
    // Before its first show, the window shows itself once its page is ready.
    if (this.win.isDestroyed() || !this.win.isVisible()) return
    if (this.win.isMinimized()) this.win.restore()
    this.win.focus()
    // macOS leaves an app in the background unless it takes the front itself.
    if (process.platform === 'darwin') app.focus({ steal: true })
  }

  /** A page that does not listen for the request cannot answer, so its Folder closes at once. */
  requestClose(id: string): void {
    const host = this.hosts.find(id)
    if (!host) return
    const contents = host.view.webContents
    if (contents.isDestroyed() || contents.isCrashed() || !this.answering.has(host)) void this.close(id)
    else contents.send(PUSHES.onCloseFolderRequest.channel)
  }

  listensForClose(sender: WebContents): void {
    const host = this.hostOf(sender)
    if (host) this.answering.add(host)
  }

  setStatusOf(sender: WebContents, status: ClaudeStatus | null): void {
    const host = this.hostOf(sender)
    if (!host) return
    if (status === null) this.forgetStatus(host)
    else if (this.statuses.get(host) !== status) {
      this.statuses.set(host, status)
      this.tellShell()
    }
  }

  private forgetStatus(host: FolderHost): void {
    this.waiting.delete(host)
    if (this.statuses.delete(host)) this.tellShell()
  }

  setWaitingOf(sender: WebContents, waiting: WaitingTab[]): void {
    const host = this.hostOf(sender)
    if (host) this.waiting.set(host, waiting)
  }

  /** Goes to the Claude session that began to wait after the one the key came from (#124). */
  private nextNeedsYou(from: string | null, sender: WebContents): void {
    const all = this.hosts.entries.flatMap((h) =>
      (this.waiting.get(h) ?? []).map((w) => ({ ...w, folder: h.id })),
    )
    const fromHost = this.hostOf(sender)
    const next = nextWaiting(all, fromHost ? { folder: fromHost.id, tabId: from } : null)
    if (next) this.hosts.find(next.folder)?.runtime.focusTab(next.tabId)
  }

  showFolderOf(sender: WebContents): void {
    const host = this.hostOf(sender)
    if (host) this.show(host.id)
  }

  closeFolderOf(sender: WebContents): void {
    const host = this.hostOf(sender)
    if (host) void this.close(host.id)
  }

  async close(id: string): Promise<void> {
    const host = this.hosts.find(id)
    if (!host || this.closing || this.closingHosts.has(host)) return
    // Counts as closed from now on, even if Blueprint quits before its page has closed.
    this.setRecent(withRecent(this.recent, host.runtime.folder))
    this.rememberOpen(host)
    const closed = this.closeHost(host).then(() => {
      this.titles.delete(host)
      this.checkRecent()
      this.rememberOpen()
      if (!this.win.isDestroyed()) this.apply()
    })
    this.closingHosts.set(host, closed)
    await closed
  }

  async pickFolder(): Promise<void> {
    if (this.picking) return
    this.picking = true
    let picked: string | undefined
    try {
      const result = await dialog.showOpenDialog(this.win, { properties: ['openDirectory'] })
      picked = result.canceled ? undefined : result.filePaths[0]
    } finally {
      this.picking = false
    }
    if (picked) await this.add(picked)
  }

  openRecent(folder: string): void {
    if (!this.recent.includes(folder)) return
    if (isDirectory(folder)) void this.add(folder)
    else this.forgetRecent(folder)
  }

  forgetRecent(folder: string): void {
    if (!this.recent.includes(folder)) return
    this.setRecent(this.recent.filter((f) => f !== folder))
    this.remember({ recent: this.recent })
    this.tellShell()
  }

  setSidebar(shown: boolean): void {
    if (this.sidebar !== shown) {
      this.sidebar = shown
      this.remember({ sidebar: shown })
      this.tellShell()
    }
    this.focusShown()
  }

  runKey(action: FolderKeyAction, sender: WebContents): void {
    switch (action.kind) {
      case 'next-needs-you':
        this.nextNeedsYou(action.from, sender)
        return
      case 'add-folder':
        void this.pickFolder()
        return
      case 'toggle-sidebar':
        this.setSidebar(!this.sidebar)
        return
      case 'palette':
        this.hosts.shown?.runtime.openPalette()
        return
      case 'show-folder': {
        const host = this.hosts.entries[action.index]
        if (host) this.show(host.id)
        return
      }
    }
  }

  /**
   * One at a time, so the sidebar keeps their order. The open Folders are written once, at the end: a Folder
   * that fails to open, or a quit halfway, must not drop the ones still to come.
   */
  async restore(folders: readonly string[], shown: string | undefined): Promise<void> {
    this.restoring = true
    try {
      for (const folder of folders) await this.add(folder)
      if (shown) this.show(folderKey(shown))
    } finally {
      this.restoring = false
    }
    for (const folder of folders.toReversed())
      if (!this.hosts.find(folderKey(folder))) this.setRecent(withRecent(this.recent, folder))
    this.rememberOpen()
  }

  /** Nothing while the window closes: quitting keeps the open Folders for the next start. */
  private rememberOpen(leaving?: FolderHost): void {
    if (this.closing || this.restoring) return
    const shown = this.hosts.shown
    this.remember({
      open: this.hosts.entries.filter((h) => h !== leaving).map((h) => h.runtime.folder),
      shown: shown && shown !== leaving ? shown.runtime.folder : null,
      recent: this.recent,
    })
  }

  private setRecent(recent: string[]): void {
    this.recent = recent
    this.checkRecent()
  }

  private checkRecent(): void {
    this.recentThatExist = this.recent.filter((f) => !this.hosts.find(folderKey(f)) && isDirectory(f))
  }

  setArea(area: FolderArea): void {
    this.area = area
    for (const host of this.hosts.entries) host.view.setBounds(area)
    for (const load of this.waitingForArea.splice(0)) load()
  }

  closeAll(): Promise<void> {
    // A Folder still opening sees `closing` and ends its runtime itself.
    this.closing ??= Promise.allSettled([
      ...this.opening.values(),
      ...[...this.hosts.entries].map((h) => this.closeHost(h)),
    ]).then((results) => {
      for (const r of results)
        if (r.status === 'rejected') console.warn('Blueprint could not close a Folder:', r.reason)
    })
    return this.closing
  }

  private async open(folder: string, id: string): Promise<void> {
    let view: WebContentsView | undefined
    let runtime: FolderRuntime
    try {
      runtime = await openRuntime(folder, this.shared, (push, ...args) => {
        const contents = view?.webContents
        if (contents && !contents.isDestroyed()) contents.send(PUSHES[push].channel, ...args)
      })
    } catch (err) {
      dialog.showErrorBox(
        'Blueprint could not open the Folder',
        err instanceof Error ? err.message : String(err),
      )
      return
    }
    // The window began closing while the Folder opened: nothing may outlive it.
    if (this.closing || this.win.isDestroyed()) {
      runtime.dispose()
      return
    }
    view = new WebContentsView({ webPreferences: pageWebPreferences() })
    view.setBackgroundColor(this.background)
    const host: FolderHost = { id, runtime, view, popouts: new Set() }
    const contents = view.webContents
    guardFolderPage(
      contents,
      () => this.background,
      (child) => {
        host.popouts.add(child)
        child.setBackgroundColor(this.background)
        child.once('closed', () => host.popouts.delete(child))
        // A pop-out restored from the Dock or taskbar shows its Folder: its page draws only while the Folder shows.
        child.on('restore', () => {
          const open = this.hosts.find(host.id) === host && !this.closing && !this.closingHosts.has(host)
          if (open && this.hosts.shown !== host) this.show(host.id)
        })
        if (this.hosts.shown !== host) this.hidePopout(child)
      },
    )
    devToolsKey(contents)
    contents.on('page-title-updated', (_e, title) => {
      this.titles.set(host, title)
      if (this.hosts.shown === host) this.win.setTitle(title)
    })
    // On startup the window is in front before the page has loaded, so its focus went nowhere.
    contents.on('did-finish-load', () => {
      if (this.hosts.shown === host && !this.settings && this.win.isFocused()) contents.focus()
    })
    // A new document has not said it listens yet. Only a committed one counts: the page guard cancels the rest.
    contents.on('did-navigate', () => {
      this.answering.delete(host)
      this.forgetStatus(host)
    })
    contents.on('did-fail-load', (_e, code, _description, _url, isMainFrame) => {
      // -3 is ERR_ABORTED, a cancelled navigation, which leaves the page as it was.
      if (isMainFrame && code !== -3) {
        this.answering.delete(host)
        this.forgetStatus(host)
      }
    })
    contents.on('render-process-gone', () => {
      this.answering.delete(host)
      this.forgetStatus(host)
    })
    this.win.contentView.addChildView(view)
    this.hosts.add(host)
    this.problem = undefined
    this.settings = false
    this.setRecent(this.recent.filter((f) => folderKey(f) !== id))
    this.rememberOpen()
    this.apply()
    const load = (): void => {
      if (!contents.isDestroyed()) void contents.loadURL(this.pageUrl(`index.html?folder=${id}`))
    }
    if (this.area) load()
    else this.waitingForArea.push(load)
  }

  private apply(): void {
    const shown = this.hosts.shown
    for (const host of this.hosts.entries) {
      if (this.area) host.view.setBounds(this.area)
      host.view.setVisible(host === shown && !this.settings)
      for (const popout of host.popouts) {
        if (popout.isDestroyed()) continue
        if (host !== shown || this.settings) this.hidePopout(popout)
        else this.showPopout(popout)
      }
    }
    this.win.setTitle((shown && this.titles.get(shown)) || 'Blueprint')
    this.focusShown()
    this.tellShell()
  }

  private tellShell(): void {
    sendTo(this.win, PUSHES.onFolders.channel, this.state())
  }

  /** A minimized pop-out stays as it is: GNOME and macOS cannot restore a window hidden while minimized. */
  private hidePopout(popout: BrowserWindow): void {
    if (!popout.isVisible() || popout.isMinimized()) return
    this.hiddenPopouts.add(popout)
    popout.hide()
  }

  private showPopout(popout: BrowserWindow): void {
    if (this.hiddenPopouts.delete(popout) && !popout.isMinimized()) popout.showInactive()
  }

  private focusShown(): void {
    if (!this.win.isFocused()) return
    if (this.settings) {
      this.win.webContents.focus()
      return
    }
    const contents = this.hosts.shown?.view.webContents
    if (contents && !contents.isDestroyed()) contents.focus()
  }

  setSettingsOpen(open: boolean): void {
    if (this.settings === open) return
    this.settings = open
    this.apply()
  }

  setBackground(color: string): void {
    this.background = color
    for (const host of this.hosts.entries) {
      host.view.setBackgroundColor(color)
      for (const popout of host.popouts) if (!popout.isDestroyed()) popout.setBackgroundColor(color)
    }
  }

  /** A pop-out hears through its Folder's page. */
  broadcast<K extends PushName>(push: K, ...args: PushArgs<K>): void {
    const { channel } = PUSHES[push]
    sendTo(this.win, channel, ...args)
    for (const host of this.hosts.entries) {
      const contents = host.view.webContents
      if (!contents.isDestroyed()) contents.send(channel, ...args)
    }
  }

  /**
   * Pop-outs close after the page, whose `beforeunload` saves the layout with them in place. Each step runs
   * even when one before it failed, so the Folder's programs always end.
   */
  private async closeHost(host: FolderHost): Promise<void> {
    try {
      await closePage(host.view.webContents)
    } catch (err) {
      console.warn("Blueprint could not close a Folder's page:", err)
    }
    for (const popout of host.popouts)
      attempt(() => {
        if (!popout.isDestroyed()) popout.close()
      })
    attempt(() => host.runtime.dispose())
    this.hosts.remove(host.id)
    attempt(() => {
      if (!this.win.isDestroyed()) this.win.contentView.removeChildView(host.view)
    })
  }
}

async function closePage(contents: WebContents): Promise<void> {
  if (contents.isDestroyed()) return
  const destroyed = new Promise<void>((resolve) => contents.once('destroyed', () => resolve()))
  contents.close({ waitForBeforeUnload: true })
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), CLOSE_WAIT_MS)
  })
  if (await Promise.race([destroyed.then(() => false), late])) {
    if (!contents.isDestroyed()) contents.close()
    await destroyed
  }
  clearTimeout(timer)
}

function attempt(step: () => void): void {
  try {
    step()
  } catch (err) {
    console.warn('Blueprint could not close part of a Folder:', err)
  }
}
