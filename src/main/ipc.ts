import { clipboard, ipcMain, type WebContents } from 'electron'
import type {
  Appearance,
  ClaudeStatus,
  FolderArea,
  FolderKeyAction,
  FoldersState,
  FolderState,
  ThemeChoice,
} from '../shared/api'
import { type Audience, CALLS, callNames, type CallName, type PageCalls } from '../shared/channels'
import { layoutFile, readLayout, writeLayout } from './layout/store'
import type { NeedsYouNotifier } from './notify'
import type { ReviewService } from './review/service'
import type { TerminalManager } from './terminal/manager'
import type { TabStarts } from './terminal/starts'

/** What a Folder page's calls act on: the parts of its runtime they use. */
export interface IpcDeps {
  folder: FolderState
  /**
   * Whether this Blueprint holds the Folder. Another one that opened it first keeps its conversations and
   * its layout file, so this one resumes nothing and saves no layout.
   */
  holdsFolder: boolean
  manager: Pick<TerminalManager, 'foreground' | 'write' | 'resize'>
  /** Starts and stops the tabs' programs. */
  starts: Pick<TabStarts, 'start' | 'stop'>
  notifier: Pick<NeedsYouNotifier, 'notify'>
  review: Pick<ReviewService, 'setView' | 'clearOverlap' | 'diff'>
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

/** What a call's handler knows of the page that made it. A Folder page's call comes with its runtime deps. */
type Caller<A extends Audience> = A extends 'folder'
  ? { sender: WebContents; deps: IpcDeps }
  : A extends 'shell'
    ? { sender: WebContents }
    : { sender: WebContents; deps: IpcDeps | undefined }

type Audiences = { [K in CallName]: (typeof CALLS)[K]['audience'] }

/** Main's side of each call: what `window.blueprint`'s method of the same name does. */
type Handlers = {
  [K in CallName]: (
    caller: Caller<Audiences[K]>,
    ...args: Parameters<PageCalls[K]>
  ) => ReturnType<PageCalls[K]> | Awaited<ReturnType<PageCalls[K]>>
}

/** Who made a call, or undefined when its audience is another page. */
function callerOf(audience: Audience, sender: WebContents, routes: IpcRoutes): Caller<Audience> | undefined {
  if (audience === 'shell') return routes.isShell(sender) ? { sender } : undefined
  const deps = routes.depsFor(sender)
  if (audience === 'folder') return deps ? { sender, deps } : undefined
  return deps || routes.isShell(sender) ? { sender, deps } : undefined
}

/** The refusal of an `invoke` from a page the call is not for, or with arguments it does not accept. */
function refused(audience: Audience): Error {
  return new Error(
    audience === 'shell'
      ? "Only the window's own page manages its Folders."
      : 'No Folder is open for this page.',
  )
}

/**
 * Registers the channels behind `window.blueprint`, from the table in `shared/channels.ts`. Each call is
 * answered only from the page it is for and with arguments its check accepts: a refused `invoke` throws, and
 * a refused `send` does nothing. Folder calls act on the runtime of the page that calls.
 */
export function registerIpc(routes: IpcRoutes, userData: string, appearance: AppearanceRoute): void {
  const handlers: Handlers = {
    getFolder: ({ deps }) => deps.folder,
    getFolders: () => routes.state(),
    addFolder: () => routes.pickFolder(),
    showFolder: (_, id) => routes.show(id),
    closeFolder: (_, id) => routes.requestClose(id),
    setFolderStatus: ({ sender }, status) => routes.setStatusOf(sender, status),
    listensForClose: ({ sender }) => routes.listensForClose(sender),
    showThisFolder: ({ sender }) => routes.showFolderOf(sender),
    confirmCloseFolder: ({ sender }) => routes.closeFolderOf(sender),
    setFolderArea: (_, area) =>
      routes.setArea({
        x: Math.round(area.x),
        y: Math.round(area.y),
        width: Math.round(area.width),
        height: Math.round(area.height),
      }),
    setSidebar: (_, shown) => routes.setSidebar(shown),
    openRecent: (_, folder) => routes.openRecent(folder),
    forgetRecent: (_, folder) => routes.forgetRecent(folder),
    runFolderKey: (_, action) => routes.runKey(action),
    setSettingsOpen: (_, open) => routes.setSettingsOpen(open),
    getAppearance: () => appearance.get(),
    setThemeChoice: (_, choice) => appearance.set(choice),
    startTerminal: ({ deps }, req) => deps.starts.start(req),
    stopTerminal: ({ deps }, tabId) => deps.starts.stop(tabId),
    foregroundProgram: ({ deps }, tabId) => deps.manager.foreground(tabId),
    write: ({ deps }, tabId, data) => deps.manager.write(tabId, data),
    resize: ({ deps }, tabId, cols, rows) => deps.manager.resize(tabId, cols, rows),
    writeClipboard: (_, text) => void clipboard.writeText(text),
    readClipboard: () => clipboard.readText(),
    notify: ({ deps }, tabId, tabTitle) => deps.notifier.notify(tabId, tabTitle),
    setReviewView: ({ deps }, view) => deps.review.setView(view),
    clearOverlap: ({ deps }, tabId) => deps.review.clearOverlap(tabId),
    reviewDiff: ({ deps }, path) => deps.review.diff(path),
    getLayout: ({ deps }) => {
      const folder = deps.folder.folder
      return folder ? (readLayout(layoutFile(userData, folder))?.dockview ?? null) : null
    },
    saveLayout: ({ deps }, dockview) => {
      const folder = deps.folder.folder
      if (!folder || !deps.holdsFolder) return
      try {
        writeLayout(layoutFile(userData, folder), folder, { dockview })
      } catch (err) {
        console.warn('Blueprint could not save the layout:', err)
      }
    },
  }

  for (const name of callNames()) {
    const { channel, kind, audience, args: accepts } = CALLS[name]
    // The table's check vouches for the arguments, and the audience for the caller's shape.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript cannot tie a name's handler to its own entry
    const handler = handlers[name] as (caller: Caller<Audience>, ...args: unknown[]) => unknown
    if (kind === 'invoke') {
      ipcMain.handle(channel, (e, ...args: unknown[]) => {
        const caller = callerOf(audience, e.sender, routes)
        if (!caller || !accepts(args)) throw refused(audience)
        return handler(caller, ...args)
      })
    } else {
      ipcMain.on(channel, (e, ...args: unknown[]) => {
        const caller = callerOf(audience, e.sender, routes)
        if (caller && accepts(args)) handler(caller, ...args)
      })
    }
  }

  // Answered at once, while the page's preload waits: a page draws in its theme from the first paint.
  ipcMain.on('appearance:now', (e) => {
    e.returnValue = callerOf('any', e.sender, routes) ? appearance.get() : null
  })
}
