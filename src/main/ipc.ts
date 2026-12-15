import { clipboard, ipcMain, shell, type WebContents } from 'electron'
import type {
  About,
  Appearance,
  ClaudeStatus,
  FolderArea,
  FolderKeyAction,
  FoldersState,
  FolderState,
  Preferences,
  ThemeChoice,
  WaitingTab,
} from '../shared/api'
import { type Audience, CALLS, callNames, type CallName, type PageCalls } from '../shared/channels'
import { layoutFile, readLayout, writeLayout } from './layout/store'
import type { NeedsYouNotifier } from './notify'
import type { ReviewService } from './review/service'
import type { TerminalManager } from './terminal/manager'
import type { TabStarts } from './terminal/starts'

export interface IpcDeps {
  folder: FolderState
  /** False when another Blueprint opened the Folder first: it keeps the conversations and the layout. */
  holdsFolder: boolean
  manager: Pick<TerminalManager, 'foreground' | 'write' | 'resize'>
  starts: Pick<TabStarts, 'start' | 'stop'>
  notifier: Pick<NeedsYouNotifier, 'notify'>
  review: Pick<ReviewService, 'setView' | 'clearOverlap' | 'diff' | 'fileOf'>
}

export interface IpcRoutes {
  /** Undefined refuses the call. */
  depsFor(sender: WebContents): IpcDeps | undefined
  isShell(sender: WebContents): boolean
  state(): FoldersState
  pickFolder(): Promise<void>
  show(id: string): void
  requestClose(id: string): void
  showFolderOf(sender: WebContents): void
  closeFolderOf(sender: WebContents): void
  listensForClose(sender: WebContents): void
  setStatusOf(sender: WebContents, status: ClaudeStatus | null): void
  setWaitingOf(sender: WebContents, waiting: WaitingTab[]): void
  setArea(area: FolderArea): void
  setSidebar(shown: boolean): void
  openRecent(folder: string): void
  forgetRecent(folder: string): void
  /** The sender is the page the key came from, which tells which Folder `from` is in. */
  runKey(action: FolderKeyAction, sender: WebContents): void
  setSettingsOpen(open: boolean): void
}

export interface AppearanceRoute {
  get(): Appearance
  set(choice: ThemeChoice): void
}

export interface PreferencesRoute {
  get(): Preferences
  set(patch: Partial<Preferences>): string | null
  about(): Promise<About>
  showLog(): void
}

type Caller<A extends Audience> = A extends 'folder'
  ? { sender: WebContents; deps: IpcDeps }
  : A extends 'shell'
    ? { sender: WebContents }
    : { sender: WebContents; deps: IpcDeps | undefined }

type Audiences = { [K in CallName]: (typeof CALLS)[K]['audience'] }

type Handlers = {
  [K in CallName]: (
    caller: Caller<Audiences[K]>,
    ...args: Parameters<PageCalls[K]>
  ) => ReturnType<PageCalls[K]> | Awaited<ReturnType<PageCalls[K]>>
}

function callerOf(audience: Audience, sender: WebContents, routes: IpcRoutes): Caller<Audience> | undefined {
  if (audience === 'shell') return routes.isShell(sender) ? { sender } : undefined
  const deps = routes.depsFor(sender)
  if (audience === 'folder') return deps ? { sender, deps } : undefined
  return deps || routes.isShell(sender) ? { sender, deps } : undefined
}

function refused(audience: Audience): Error {
  return new Error(
    audience === 'shell'
      ? "Only the window's own page manages its Folders."
      : 'No Folder is open for this page.',
  )
}

/** Each call is answered only from the page it is for, with arguments its check accepts. */
export function registerIpc(
  routes: IpcRoutes,
  userData: string,
  appearance: AppearanceRoute,
  preferences: PreferencesRoute,
): void {
  const handlers: Handlers = {
    getFolder: ({ deps }) => deps.folder,
    getFolders: () => routes.state(),
    addFolder: () => routes.pickFolder(),
    showFolder: (_, id) => routes.show(id),
    closeFolder: (_, id) => routes.requestClose(id),
    setFolderStatus: ({ sender }, status) => routes.setStatusOf(sender, status),
    setWaiting: ({ sender }, waiting) => routes.setWaitingOf(sender, waiting),
    listensForClose: ({ sender }) => routes.listensForClose(sender),
    showThisFolder: ({ sender }) => routes.showFolderOf(sender),
    confirmCloseFolder: ({ sender }) => routes.closeFolderOf(sender),
    // The page measures in its own pixels, which its zoom (the text size) makes larger than the window's.
    setFolderArea: ({ sender }, area) => {
      const zoom = sender.getZoomFactor()
      routes.setArea({
        x: Math.round(area.x * zoom),
        y: Math.round(area.y * zoom),
        width: Math.round(area.width * zoom),
        height: Math.round(area.height * zoom),
      })
    },
    setSidebar: (_, shown) => routes.setSidebar(shown),
    openRecent: (_, folder) => routes.openRecent(folder),
    forgetRecent: (_, folder) => routes.forgetRecent(folder),
    runFolderKey: ({ sender }, action) => routes.runKey(action, sender),
    setSettingsOpen: (_, open) => routes.setSettingsOpen(open),
    getAppearance: () => appearance.get(),
    setThemeChoice: (_, choice) => appearance.set(choice),
    getPreferences: () => preferences.get(),
    setPreferences: (_, patch) => preferences.set(patch),
    getAbout: () => preferences.about(),
    showLog: () => preferences.showLog(),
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
    // Only a file the list shows, so a page cannot open any file it names.
    openChange: async ({ deps }, path) => {
      const file = deps.review.fileOf(path)
      if (!file) return 'It is no longer in Changes.'
      const problem = await shell.openPath(file)
      return problem === '' ? null : problem
    },
    showChange: ({ deps }, path) => {
      const file = deps.review.fileOf(path)
      if (file) shell.showItemInFolder(file)
    },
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
