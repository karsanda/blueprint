import { clipboard, ipcMain, type WebContents } from 'electron'
import type {
  Appearance,
  ClaudeStatus,
  FileDiff,
  FolderArea,
  FolderKeyAction,
  FoldersState,
  FolderState,
  ReviewView,
  StartRequest,
  StartResult,
  ThemeChoice,
} from '../shared/api'
import { isThemeChoice } from './appearance'
import { isFolderStatus } from '../shared/status'
import { isRecord, layoutFile, readLayout, writeLayout } from './layout/store'
import type { NeedsYouNotifier } from './notify'
import type { ReviewService } from './review/service'
import type { TerminalManager } from './terminal/manager'
import type { TabStarts } from './terminal/starts'

export interface IpcDeps {
  folder: FolderState
  /**
   * Whether this Blueprint holds the Folder. Another one that opened it first keeps its conversations and
   * its layout file, so this one resumes nothing and saves no layout.
   */
  holdsFolder: boolean
  manager: TerminalManager
  /** Starts and stops the tabs' programs, and routes their hooks. */
  starts: TabStarts
  notifier: NeedsYouNotifier
  review: ReviewService
}

/** How the channels find what they act on. */
export interface IpcRoutes {
  /** The runtime deps of the Folder whose page sent the call; undefined refuses it. */
  depsFor(sender: WebContents): IpcDeps | undefined
  /** Whether the call came from the window's shell page, the only page the `folders:*` channels answer. */
  isShell(sender: WebContents): boolean
  state(): FoldersState
  /** Asks the Developer for a Folder, then opens and shows it. */
  pickFolder(): Promise<void>
  /** Shows the open Folder with this id; any other id does nothing. */
  show(id: string): void
  /** Asks the Folder with this id's page to close it; the page confirms or asks. */
  requestClose(id: string): void
  /** The Folder of this page: shows it. */
  showFolderOf(sender: WebContents): void
  /** The Folder of this page: closes it. */
  closeFolderOf(sender: WebContents): void
  /** The Folder of this page: its page listens for close requests from now on. */
  listensForClose(sender: WebContents): void
  /** The Folder of this page: its Claude sessions' most urgent status, `null` when none runs. */
  setStatusOf(sender: WebContents, status: ClaudeStatus | null): void
  setArea(area: FolderArea): void
  /** Shows or hides the sidebar. */
  setSidebar(shown: boolean): void
  /** Opens a recent Folder; a path that is not in the list does nothing. */
  openRecent(folder: string): void
  /** Takes a Folder out of the recent Folders. */
  forgetRecent(folder: string): void
  /** Carries out a Folder key. */
  runKey(action: FolderKeyAction): void
  /** Shows or closes Settings in place of the shown Folder. */
  setSettingsOpen(open: boolean): void
}

/** The theme choice and the theme it draws in, which every Blueprint page reads and the shell page sets. */
export interface AppearanceRoute {
  get(): Appearance
  set(choice: ThemeChoice): void
}

/** The refusal of an `invoke` from a page that has no Folder here. */
function refused(): Error {
  return new Error('No Folder is open for this page.')
}

/** The refusal of a `folders:*` call from a page other than the shell page. */
function notShell(): Error {
  return new Error("Only the window's own page manages its Folders.")
}

/** Whether a page sent a usable area: four finite numbers, none below 0. */
function isArea(value: unknown): value is FolderArea {
  if (!isRecord(value)) return false
  return ['x', 'y', 'width', 'height'].every((k) => {
    const n = value[k]
    return typeof n === 'number' && Number.isFinite(n) && n >= 0
  })
}

/** Whether a page sent a Folder key's action: a kind it knows, and for a Folder's number, 0 to 8. */
function isFolderKeyAction(value: unknown): value is FolderKeyAction {
  if (!isRecord(value)) return false
  if (value.kind === 'add-folder' || value.kind === 'toggle-sidebar') return true
  const index = value.index
  return (
    value.kind === 'show-folder' &&
    typeof index === 'number' &&
    Number.isInteger(index) &&
    index >= 0 &&
    index <= 8
  )
}

/**
 * Registers the channels behind `window.blueprint`. Folder channels act on the runtime of the page that
 * calls, and the `folders:*` channels answer the shell page only.
 */
export function registerIpc(routes: IpcRoutes, userData: string, appearance: AppearanceRoute): void {
  ipcMain.handle('appearance:get', (e): Appearance => {
    if (!routes.isShell(e.sender) && !routes.depsFor(e.sender)) throw refused()
    return appearance.get()
  })
  // Answered at once, while the page's preload waits: a page draws in its theme from the first paint.
  ipcMain.on('appearance:now', (e) => {
    e.returnValue = routes.isShell(e.sender) || routes.depsFor(e.sender) ? appearance.get() : null
  })
  ipcMain.on('appearance:set', (e, choice: unknown) => {
    if (routes.isShell(e.sender) && isThemeChoice(choice)) appearance.set(choice)
  })
  ipcMain.on('folders:settings', (e, open: unknown) => {
    if (routes.isShell(e.sender) && typeof open === 'boolean') routes.setSettingsOpen(open)
  })

  ipcMain.handle('folder:get', (e): FolderState => {
    const deps = routes.depsFor(e.sender)
    if (!deps) throw refused()
    return deps.folder
  })

  ipcMain.handle('folders:get', (e): FoldersState => {
    if (!routes.isShell(e.sender)) throw notShell()
    return routes.state()
  })
  ipcMain.handle('folders:add', (e): Promise<void> => {
    if (!routes.isShell(e.sender)) throw notShell()
    return routes.pickFolder()
  })
  ipcMain.on('folders:show', (e, id: unknown) => {
    if (routes.isShell(e.sender) && typeof id === 'string') routes.show(id)
  })
  ipcMain.on('folders:close', (e, id: unknown) => {
    if (routes.isShell(e.sender) && typeof id === 'string') routes.requestClose(id)
  })
  ipcMain.on('folder:show', (e) => routes.showFolderOf(e.sender))
  ipcMain.on('folder:close-confirmed', (e) => routes.closeFolderOf(e.sender))
  ipcMain.on('folder:status', (e, status: unknown) => {
    if (isFolderStatus(status)) routes.setStatusOf(e.sender, status)
  })
  ipcMain.on('folder:close-ready', (e) => routes.listensForClose(e.sender))
  ipcMain.on('folders:sidebar', (e, shown: unknown) => {
    if (routes.isShell(e.sender) && typeof shown === 'boolean') routes.setSidebar(shown)
  })
  ipcMain.on('folders:open-recent', (e, folder: unknown) => {
    if (routes.isShell(e.sender) && typeof folder === 'string') routes.openRecent(folder)
  })
  ipcMain.on('folders:forget-recent', (e, folder: unknown) => {
    if (routes.isShell(e.sender) && typeof folder === 'string') routes.forgetRecent(folder)
  })
  // The keys act from whichever Blueprint page has the keyboard: the shell page or a Folder page.
  ipcMain.on('folders:key', (e, action: unknown) => {
    if ((routes.isShell(e.sender) || routes.depsFor(e.sender)) && isFolderKeyAction(action))
      routes.runKey(action)
  })
  ipcMain.on('folders:area', (e, area: unknown) => {
    if (!routes.isShell(e.sender) || !isArea(area)) return
    routes.setArea({
      x: Math.round(area.x),
      y: Math.round(area.y),
      width: Math.round(area.width),
      height: Math.round(area.height),
    })
  })

  ipcMain.handle('terminal:start', (e, req: StartRequest): Promise<StartResult> => {
    const deps = routes.depsFor(e.sender)
    if (!deps) throw refused()
    return deps.starts.start(req)
  })
  ipcMain.on('terminal:stop', (e, tabId: string) => routes.depsFor(e.sender)?.starts.stop(tabId))
  ipcMain.handle('terminal:foreground', (e, tabId: string): Promise<string | null> => {
    const deps = routes.depsFor(e.sender)
    if (!deps) throw refused()
    return deps.manager.foreground(tabId)
  })
  ipcMain.on('terminal:write', (e, tabId: string, data: string) =>
    routes.depsFor(e.sender)?.manager.write(tabId, data),
  )
  ipcMain.on('terminal:resize', (e, tabId: string, cols: number, rows: number) =>
    routes.depsFor(e.sender)?.manager.resize(tabId, cols, rows),
  )

  ipcMain.on('status:notify', (e, tabId: string, tabTitle: string) =>
    routes.depsFor(e.sender)?.notifier.notify(tabId, tabTitle),
  )

  ipcMain.on('review:view', (e, view: ReviewView) => routes.depsFor(e.sender)?.review.setView(view))
  ipcMain.on('review:clear-overlap', (e, tabId: string) =>
    routes.depsFor(e.sender)?.review.clearOverlap(tabId),
  )
  ipcMain.handle('review:diff', (e, path: string): Promise<FileDiff> => {
    const deps = routes.depsFor(e.sender)
    if (!deps) throw refused()
    return deps.review.diff(path)
  })

  ipcMain.handle('layout:get', (e): unknown => {
    const deps = routes.depsFor(e.sender)
    if (!deps) throw refused()
    const folder = deps.folder.folder
    return folder ? (readLayout(layoutFile(userData, folder))?.dockview ?? null) : null
  })
  ipcMain.on('layout:save', (e, dockview: unknown) => {
    const deps = routes.depsFor(e.sender)
    const folder = deps?.folder.folder
    if (!deps || !folder || !deps.holdsFolder) return
    try {
      writeLayout(layoutFile(userData, folder), folder, { dockview })
    } catch (err) {
      console.warn('Blueprint could not save the layout:', err)
    }
  })

  ipcMain.on('clipboard:write', (e, text: string) => {
    if (routes.depsFor(e.sender)) void clipboard.writeText(text)
  })
  ipcMain.handle('clipboard:read', async (e): Promise<string> => {
    if (!routes.depsFor(e.sender)) throw refused()
    return clipboard.readText()
  })
}
