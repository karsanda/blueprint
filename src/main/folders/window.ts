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
import type { ClaudeStatus, FolderArea, FolderKeyAction, FoldersState } from '../../shared/api'
import { PUSHES, type PushArgs, type PushName } from '../../shared/channels'
import { folderLabel } from '../../shared/folders'
import { isDirectory } from '../folder'
import { guardFolderPage } from '../guard'
import type { IpcDeps, IpcRoutes } from '../ipc'
import { folderKey } from '../layout/store'
import { sendTo } from '../send'
import type { HookInput } from '../status/hooks'
import { FolderList } from './list'
import { type FolderRuntime, openRuntime, type RuntimeShared } from './runtime'
import { type FoldersFile, type FoldersPatch, withRecent } from './state'

/** How long closing waits for a Folder page's `beforeunload`, which saves its layout, before it closes anyway. */
const CLOSE_WAIT_MS = 3000

/** What the window starts from, and where it keeps what it should remember. */
export interface FolderWindowOptions {
  /** Why the Folder argument did not open; the start screen says it. */
  problem?: string
  /** `folders.json` as the last run left it. */
  saved?: FoldersFile | null
  /** Writes a change to `folders.json`. */
  remember?: (patch: FoldersPatch) => void
  /** The colour theme's window background, which a view shows before its page draws. */
  background?: string
}

/** One open Folder in the window: its runtime, the view that shows its page, and that page's pop-out windows. */
export interface FolderHost {
  /** `runtime.id`. */
  readonly id: string
  runtime: FolderRuntime
  view: WebContentsView
  popouts: Set<BrowserWindow>
}

/** The preferences of every Blueprint page: the shell page and each Folder page. */
export function pageWebPreferences(): WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
  }
}

/** F12 opens a page's developer tools in a run that is not packaged. */
export function devToolsKey(contents: WebContents): void {
  if (app.isPackaged) return
  contents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') {
      contents.toggleDevTools()
      event.preventDefault()
    }
  })
}

/**
 * The window's open Folders. Each Folder's page is a view laid over the shell page's Folder area; only the
 * shown one is visible. It satisfies `IpcRoutes`, and `registerIpc(folders, userData)` takes it.
 */
export class FolderWindow implements IpcRoutes {
  readonly hosts = new FolderList<FolderHost>()
  private area: FolderArea | undefined
  /** Folder pages that wait for the first area, so their terminals start at the size they keep. */
  private waitingForArea: (() => void)[] = []
  /** Each Folder page's own title, which the window takes while that Folder shows. */
  private readonly titles = new WeakMap<FolderHost, string>()
  /** Folders whose runtime is opening, so a second add of one waits for the first. */
  private readonly opening = new Map<string, Promise<void>>()
  /** Folders being closed, each with its close: a second request starts no second close, and an add waits. */
  private readonly closingHosts = new WeakMap<FolderHost, Promise<void>>()
  /**
   * Folders whose page listens for close requests, as the page itself said. A page that crashed, failed to
   * load or has not loaded never said so, and neither does an error page put in its place.
   */
  private readonly answering = new WeakSet<FolderHost>()
  /** Each Folder page's most urgent Claude status, as the page said; none while no session runs. */
  private readonly statuses = new WeakMap<FolderHost, ClaudeStatus>()
  /** The pop-out windows this code hid with their Folder, which it shows again with it. */
  private readonly hiddenPopouts = new WeakSet<BrowserWindow>()
  private closing: Promise<void> | undefined
  /** Whether the folder picker is open, so a second Ctrl+Shift+O opens no second one. */
  private picking = false
  private problem: string | undefined
  private sidebar: boolean
  /** Whether Settings show in place of the shown Folder: then no Folder view is visible. */
  private settings = false
  private background: string
  /** The recent Folders, the one closed last first, whether they still exist or not. */
  private recent: string[]
  /** The recent Folders that existed when the list last changed: `state()` runs on every status change. */
  private recentThatExist: string[] = []
  /** Set while `restore` opens the saved Folders: it writes the open Folders once, at its end. */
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
    this.background = options.background ?? '#163b6a'
    this.recent = options.saved?.recent ?? []
    this.checkRecent()
    this.remember = options.remember ?? (() => undefined)
    // The window's title is the shown Folder's, never the shell page's.
    win.on('page-title-updated', (e) => e.preventDefault())
    // The window gives the keyboard to its own page when it comes to the front; the shown Folder should have it.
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
      // A Folder deleted since it closed is left out.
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

  /** Gives a hook to the open Folder whose tab's start made `startKey`; a key no Folder owns is dropped. */
  async hook(startKey: string, e: HookInput): Promise<void> {
    await this.hosts.entries.find((h) => h.runtime.owns(startKey))?.runtime.hook(startKey, e)
  }

  /** Refreshes the shown Folder's review, which may have missed changes while no window had the focus. */
  refreshShownReview(): void {
    this.hosts.shown?.runtime.refreshReview()
  }

  /**
   * Opens a Folder in a new view and shows it; an open Folder is shown instead, and a closing one reopens.
   * Once the window closes, nothing opens: a Folder opened then would hold its lock past the quit.
   */
  add(folder: string): Promise<void> {
    if (this.closing) return Promise.resolve()
    const id = folderKey(folder)
    const host = this.hosts.find(id)
    const closing = host && this.closingHosts.get(host)
    // The add runs again once the close is done, and then sees whether the window began closing meanwhile.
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

  /**
   * Shows an open Folder: only its view and pop-out windows are visible, and it takes the window's title and the keyboard. Its
   * review may have missed changes made while it was hidden, so it refreshes. An id that is not open does
   * nothing.
   */
  show(id: string): void {
    if (!this.hosts.show(id)) return
    // Picking a Folder closes Settings: the Developer wants to see it.
    this.settings = false
    this.rememberOpen()
    this.apply()
    this.refreshShownReview()
  }

  /** Brings the window to the front, from minimized too, as a second start of Blueprint does. */
  toFront(): void {
    // Before its first show, the window shows itself once its page is ready.
    if (this.win.isDestroyed() || !this.win.isVisible()) return
    if (this.win.isMinimized()) this.win.restore()
    this.win.focus()
    // macOS leaves an app in the background where it is unless it takes the front itself.
    if (process.platform === 'darwin') app.focus({ steal: true })
  }

  /**
   * Asks a Folder's page to close it: it confirms at once when nothing works, else shows itself and asks. A
   * page that does not listen for the request cannot answer, so its Folder closes at once.
   */
  requestClose(id: string): void {
    const host = this.hosts.find(id)
    if (!host) return
    const contents = host.view.webContents
    if (contents.isDestroyed() || contents.isCrashed() || !this.answering.has(host)) void this.close(id)
    else contents.send(PUSHES.onCloseFolderRequest.channel)
  }

  /** The Folder page that sent the call listens for close requests from now on. */
  listensForClose(sender: WebContents): void {
    const host = this.hostOf(sender)
    if (host) this.answering.add(host)
  }

  /** The Folder page that sent the call has this status now; the shell page hears of a change only. */
  setStatusOf(sender: WebContents, status: ClaudeStatus | null): void {
    const host = this.hostOf(sender)
    if (!host) return
    if (status === null) this.forgetStatus(host)
    else if (this.statuses.get(host) !== status) {
      this.statuses.set(host, status)
      this.tellShell()
    }
  }

  /** A page that is gone, replaced, or reports `null` shows no status: its sessions are not running. */
  private forgetStatus(host: FolderHost): void {
    if (this.statuses.delete(host)) this.tellShell()
  }

  /** Shows the Folder whose page sent the call. */
  showFolderOf(sender: WebContents): void {
    const host = this.hostOf(sender)
    if (host) this.show(host.id)
  }

  /** Closes the Folder whose page sent the call. */
  closeFolderOf(sender: WebContents): void {
    const host = this.hostOf(sender)
    if (host) void this.close(host.id)
  }

  /**
   * Closes one Folder as `closeAll` does, then shows the Folder that took its place, or the start screen when
   * none is left. It never rejects.
   */
  async close(id: string): Promise<void> {
    const host = this.hosts.find(id)
    if (!host || this.closing || this.closingHosts.has(host)) return
    // The Folder counts as closed from now on, even if Blueprint quits before its page has closed.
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

  /** The folder picker over the window, then `add` of the picked Folder. One picker at a time. */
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

  /**
   * Opens a recent Folder as the picker would. Only a path in the list opens; one that no longer exists
   * leaves the list instead.
   */
  openRecent(folder: string): void {
    if (!this.recent.includes(folder)) return
    if (isDirectory(folder)) void this.add(folder)
    else this.forgetRecent(folder)
  }

  /** Takes a Folder out of the recent Folders. */
  forgetRecent(folder: string): void {
    if (!this.recent.includes(folder)) return
    this.setRecent(this.recent.filter((f) => f !== folder))
    this.remember({ recent: this.recent })
    this.tellShell()
  }

  /** Shows or hides the sidebar, remembers it, and gives the keyboard back to the shown Folder. */
  setSidebar(shown: boolean): void {
    if (this.sidebar !== shown) {
      this.sidebar = shown
      this.remember({ sidebar: shown })
      this.tellShell()
    }
    this.focusShown()
  }

  /** Carries out a Folder key, from the shell page or any Folder page. */
  runKey(action: FolderKeyAction): void {
    switch (action.kind) {
      case 'add-folder':
        void this.pickFolder()
        return
      case 'toggle-sidebar':
        this.setSidebar(!this.sidebar)
        return
      case 'show-folder': {
        const host = this.hosts.entries[action.index]
        if (host) this.show(host.id)
        return
      }
    }
  }

  /**
   * Opens the Folders a start should open, one at a time so the sidebar keeps their order, and shows `shown`.
   * The open Folders are written once, at the end: a Folder that fails to open, or a quit halfway, must not
   * drop the ones still to come. A saved Folder that failed to open joins the recent Folders.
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

  /**
   * Writes the open Folders, less `leaving`, and the shown one, with the recent Folders, which change with
   * them. Nothing while the window closes, since quitting keeps the open Folders for the next start, nor while
   * `restore` runs.
   */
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

  /** Which recent Folders still exist: checked when the list changes, not on every update. */
  private checkRecent(): void {
    this.recentThatExist = this.recent.filter((f) => !this.hosts.find(folderKey(f)) && isDirectory(f))
  }

  setArea(area: FolderArea): void {
    this.area = area
    for (const host of this.hosts.entries) host.view.setBounds(area)
    for (const load of this.waitingForArea.splice(0)) load()
  }

  /**
   * Closes every Folder page (each saves its layout first), then its pop-outs and runtime. It never rejects:
   * a Folder that fails to close is logged, and the others still close.
   */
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
    // The runtime sends to the view's page only, once the view exists.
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
        // A minimized pop-out stays in the Dock or taskbar while its Folder is hidden. Brought back from there,
        // it shows its Folder: its page draws only while the Folder shows.
        child.on('restore', () => {
          const open = this.hosts.find(host.id) === host && !this.closing && !this.closingHosts.has(host)
          if (open && this.hosts.shown !== host) this.show(host.id)
        })
        // A pop-out that opens while its Folder is hidden is hidden at once.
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
    // A document that took the page's place has not said it listens yet. Only one that commits counts: the
    // page guard cancels every navigation the page starts itself, and the page stays as it was.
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
    // A Folder the Developer opens is what they want to see.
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

  /** Lays out every view, shows only the shown one, and tells the shell page. */
  private apply(): void {
    const shown = this.hosts.shown
    for (const host of this.hosts.entries) {
      if (this.area) host.view.setBounds(this.area)
      host.view.setVisible(host === shown && !this.settings)
      // The pop-outs follow their Folder.
      for (const popout of host.popouts) {
        if (popout.isDestroyed()) continue
        // Settings take the shown Folder's place, its pop-outs' too.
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

  /**
   * Asks the window, not what this code did last: something else may have shown it again since. A minimized
   * pop-out is out of sight already, and stays as it is: a desktop cannot bring back minimized a window that
   * was hidden, so it would never come back at all (GNOME, macOS).
   */
  private hidePopout(popout: BrowserWindow): void {
    if (!popout.isVisible() || popout.isMinimized()) return
    this.hiddenPopouts.add(popout)
    popout.hide()
  }

  /**
   * Shows again only a pop-out this code hid, unless it has been minimized since: something else may have
   * shown it while its Folder was hidden. Showing never takes the keyboard from the main window.
   */
  private showPopout(popout: BrowserWindow): void {
    if (this.hiddenPopouts.delete(popout) && !popout.isMinimized()) popout.showInactive()
  }

  /** Gives the keyboard to the shown Folder, or to the window's own page while Settings show there. */
  private focusShown(): void {
    if (!this.win.isFocused()) return
    if (this.settings) {
      this.win.webContents.focus()
      return
    }
    const contents = this.hosts.shown?.view.webContents
    if (contents && !contents.isDestroyed()) contents.focus()
  }

  /** Shows Settings in place of the shown Folder, or closes them and shows that Folder again. */
  setSettingsOpen(open: boolean): void {
    if (this.settings === open) return
    this.settings = open
    this.apply()
  }

  /** A new colour theme's background, for every view and pop-out window and the ones still to come. */
  setBackground(color: string): void {
    this.background = color
    for (const host of this.hosts.entries) {
      host.view.setBackgroundColor(color)
      for (const popout of host.popouts) if (!popout.isDestroyed()) popout.setBackgroundColor(color)
    }
  }

  /** Sends to every Blueprint page: the window's own and each Folder's. A pop-out hears through its Folder. */
  broadcast<K extends PushName>(push: K, ...args: PushArgs<K>): void {
    const { channel } = PUSHES[push]
    sendTo(this.win, channel, ...args)
    for (const host of this.hosts.entries) {
      const contents = host.view.webContents
      if (!contents.isDestroyed()) contents.send(channel, ...args)
    }
  }

  /** Each step runs even when one before it failed, so the Folder's programs always end. */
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

/** Closes a Folder page once its `beforeunload` has saved the layout with the pop-outs in place, or after 3 s. */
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

/** One step of closing a Folder: a failure is logged, and the steps after it still run. */
function attempt(step: () => void): void {
  try {
    step()
  } catch (err) {
    console.warn('Blueprint could not close part of a Folder:', err)
  }
}
