import { userInfo } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, Menu, nativeTheme, net, protocol, screen } from 'electron'
import type { WindowBounds } from '../shared/api'
import {
  AppearanceService,
  readThemeChoice,
  settingsFile,
  THEME_BACKGROUND,
  writeThemeChoice,
} from './appearance'
import { detachedArgs, devUserData, shouldDetach, takeDetachMarker } from './detach'
import { e2eLog } from './e2e'
import { loginEnvironment, mergeEnvironment, needsLoginEnvironment } from './environment'
import { isDirectory, resolveFolder } from './folder'
import { guardPage } from './guard'
import { macMenuTemplate } from './menu'
import { registerIpc } from './ipc'
import type { RuntimeShared } from './folders/runtime'
import { foldersToOpen } from './folders/start'
import { foldersFile, readFoldersFile, writeFoldersFile } from './folders/state'
import { devToolsKey, FolderWindow, pageWebPreferences } from './folders/window'
import { initialWindow, layoutFile, readLayout } from './layout/store'
import { rendererFile } from './protocol'
import { createReviewDir } from './review/git'
import { createHookDir, hookSettings, writeHookSettings } from './status/hooks'
import { type HookListener, startHookListener } from './status/listener'

/** Where the window opens: the saved bounds when they are still on a display, the default otherwise. */
function createWindow(start: ReturnType<typeof initialWindow>, background: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    ...start.bounds,
    title: 'Blueprint',
    backgroundColor: background,
    show: false,
    webPreferences: pageWebPreferences(),
  })
  // Blueprint asks for no browser permissions. Denying them also keeps the ligatures add-on on its built-in list.
  // The Folder pages share the session, so this covers them too.
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  win.once('ready-to-show', () => {
    if (start.maximized) win.maximize()
    win.show()
  })
  // The shell page opens no window.
  guardPage(win.webContents, () => false)
  devToolsKey(win.webContents)
  return win
}

/** A page of Blueprint's renderer: from the dev server in `pnpm dev`, from blueprint://app/ otherwise. */
function pageUrl(file: string): string {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  return !app.isPackaged && devUrl ? `${devUrl}/${file}` : `blueprint://app/${file}`
}

// `blueprint <folder>` from a terminal: hand over to a detached copy and give the prompt back.
const isCopy = takeDetachMarker(process.env)
if (shouldDetach({ packaged: app.isPackaged, stdinIsTTY: process.stdin.isTTY, isCopy })) {
  spawn(process.execPath, detachedArgs(process.argv, process.cwd()), {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, BLUEPRINT_DETACHED: '1' },
  }).unref()
  process.exit(0)
}

// `pnpm dev` keeps its settings apart from the installed app's.
const devData = devUserData({
  packaged: app.isPackaged,
  name: app.getName(),
  appData: app.getPath('appData'),
})
if (devData) app.setPath('userData', devData)

// One Blueprint per user data: a second start hands its Folder to the running one, which adds and shows it,
// and exits. The e2e tests of two Blueprints on one Folder (#29) skip the lock.
const ownInstance = process.env['BLUEPRINT_E2E'] === '1' && process.env['BLUEPRINT_E2E_OWN_INSTANCE'] === '1'
const firstBlueprint = ownInstance || app.requestSingleInstanceLock()
if (!firstBlueprint) app.quit()

// dockview refuses to pop a pane out of a `file:` page, so the renderer is served from blueprint://app/.
protocol.registerSchemesAsPrivileged([
  { scheme: 'blueprint', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

// No app menu on Ubuntu: its shortcuts (Ctrl+W closes, Ctrl+R reloads) would take keys from the terminals.
// macOS gets a small standard one, for Cmd+C, Cmd+V and Cmd+Q.
// The window's Folders, once it exists: the menu's File › Open Folder… and the hook listener act on them.
let folders: FolderWindow | undefined
Menu.setApplicationMenu(
  process.platform === 'darwin'
    ? Menu.buildFromTemplate(macMenuTemplate(() => void folders?.pickFolder()))
    : null,
)

// A second start comes in through here, once the window and its Folders exist.
let foldersReady: (folders: FolderWindow) => void = () => undefined
const whenFolders = new Promise<FolderWindow>((resolve) => {
  foldersReady = resolve
})
app.on('second-instance', (_event, argv, workingDirectory) => {
  const named = resolveFolder(argv, { packaged: app.isPackaged, cwd: workingDirectory })
  e2eLog(`second start, Folder ${named.folder ?? 'none'}`)
  void whenFolders.then(async (f) => {
    f.toFront()
    if (named.problem) dialog.showErrorBox('Blueprint could not open the Folder', named.problem)
    if (named.folder) await f.add(named.folder)
  })
})

void app.whenReady().then(async () => {
  if (!firstBlueprint) return
  const rendererDir = join(__dirname, '../renderer')
  protocol.handle('blueprint', (request) => {
    const file = rendererFile(rendererDir, request.url)
    return file ? net.fetch(pathToFileURL(file).toString()) : new Response(null, { status: 404 })
  })
  // Started by the desktop, Blueprint takes the login shell's environment before it starts any program, so
  // Claude Code and its tools find what the Developer's terminal would.
  if (needsLoginEnvironment(process.env)) {
    const login = await loginEnvironment(process.env['SHELL'] || userInfo().shell || '/bin/sh')
    if (login) process.env = mergeEnvironment(process.env, login)
  }
  const folder = resolveFolder(process.argv, { packaged: app.isPackaged, cwd: process.cwd() })
  const userData = app.getPath('userData')
  const savedFolders = readFoldersFile(foldersFile(userData))
  // The colour theme: every page reads it, and hears each change. Set once the window exists.
  let onAppearance: ((next: ReturnType<AppearanceService['get']>) => void) | undefined
  const appearance = new AppearanceService(
    readThemeChoice(settingsFile(userData)),
    nativeTheme,
    (choice) => {
      try {
        writeThemeChoice(settingsFile(userData), choice)
      } catch (err) {
        console.warn('Blueprint could not save the colour theme:', err)
      }
    },
    (next) => onAppearance?.(next),
  )
  // The window is created after the listener and settings file exist, so every handler is
  // there before any page loads.
  let win: BrowserWindow | undefined
  let reviewDir: ReturnType<typeof createReviewDir> | undefined
  let listener: HookListener | undefined
  let hookDir: ReturnType<typeof createHookDir> | undefined
  let shared: RuntimeShared
  try {
    reviewDir = createReviewDir(userData)
    const l = (listener = await startHookListener((startKey, e) => {
      // A hook goes to the Folder whose relay made its start key.
      const owner = folders?.runtimeFor(startKey)
      if (!owner) return undefined
      // The status goes out first: the review may hold the reply while it takes a snapshot.
      owner.deps.relay.hook(startKey, e)
      return owner.deps.review.hook(startKey, e)
    }))
    const hd = (hookDir = createHookDir())
    // The window's place belongs to the window; a Blueprint that never saved one takes the Folder's old place.
    const bounds =
      savedFolders?.window ??
      (folder.folder ? readLayout(layoutFile(userData, folder.folder))?.window : undefined)
    win = createWindow(
      initialWindow(
        bounds,
        screen.getAllDisplays().map((d) => d.workArea),
      ),
      THEME_BACKGROUND[appearance.get().theme],
    )
    shared = {
      userData,
      reviewRoot: reviewDir.dir,
      win,
      showFolder: (id) => folders?.show(id),
      hookSettingsFor: (startKey) =>
        writeHookSettings(hd.dir, startKey, hookSettings(shared.hookUrlFor(startKey), l.token)),
      hookUrlFor: (startKey) => `${l.url}/${startKey}`,
    }
  } catch (err) {
    // A window without status would show Idle while Claude waits, which is worse than no window.
    dialog.showErrorBox('Blueprint could not start', err instanceof Error ? err.message : String(err))
    // The cleanup below is not registered yet, so remove what was already made.
    win?.destroy()
    void listener?.close()
    hookDir?.remove()
    reviewDir?.remove()
    app.quit()
    return
  }
  const window = win
  const folderWindow = new FolderWindow(window, shared, pageUrl, {
    background: THEME_BACKGROUND[appearance.get().theme],
    problem: folder.problem,
    saved: savedFolders,
    remember: (patch) => {
      try {
        writeFoldersFile(foldersFile(userData), patch)
      } catch (err) {
        console.warn('Blueprint could not save the open Folders:', err)
      }
    },
  })
  folders = folderWindow
  onAppearance = (next) => {
    const background = THEME_BACKGROUND[next.theme]
    if (!window.isDestroyed()) window.setBackgroundColor(background)
    folderWindow.setBackground(background)
    folderWindow.broadcast('appearance:update', next)
  }
  registerIpc(folderWindow, userData, appearance)
  // The Folders open when Blueprint last quit open again, with the named one. The shell page loads once their
  // runtimes are open, as the window's page did, so it never shows the start screen for a Folder that is
  // opening. Each Folder's page loads once the shell page gives it its area.
  const start = foldersToOpen(savedFolders, folder.folder, isDirectory)
  await folderWindow.restore(start.open, start.shown)
  foldersReady(folderWindow)
  void window.loadURL(pageUrl('shell.html'))
  keepWindowBounds(window, userData)
  // Any Blueprint window coming to the front refreshes the review: a pop-out may hold the Changes pane.
  app.on('browser-window-focus', () => void folderWindow.hosts.shown?.runtime.deps.review.refresh())
  // Both events fire on quit, so the cleanup runs once.
  let cleaned = false
  const cleanUp = (): void => {
    // closeAll ended every runtime already, unless the window went without closing.
    for (const host of folderWindow.hosts.entries) host.runtime.dispose()
    if (cleaned) return
    cleaned = true
    void listener?.close()
    hookDir?.remove()
    reviewDir?.remove()
  }
  // No terminal outlives the window: quitting ends every Claude session and shell.
  app.on('window-all-closed', () => {
    e2eLog('all windows closed')
    cleanUp()
    app.quit()
  })
  // Each Folder page saves its layout, with its pop-outs still in place, before anything else closes: a
  // pop-out that closed first would dock its pane back, and not come back. So closing the window and quitting
  // both wait for closeAll first.
  let foldersClosed = false
  // Whatever fails while the Folders close, the window still closes and the app still quits.
  const closeFolders = (): Promise<void> =>
    folderWindow
      .closeAll()
      .catch((err: unknown) => console.warn('Blueprint could not close every Folder:', err))
      .then(() => {
        foldersClosed = true
      })
  window.on('close', (event) => {
    if (foldersClosed) return
    event.preventDefault()
    void closeFolders().then(() => {
      if (!window.isDestroyed()) window.close()
    })
  })
  let quitting = false
  app.on('will-quit', () => e2eLog('will quit'))
  // On macOS CI the process sometimes stays after will-quit: these show how far its exit got (#74).
  app.on('quit', (_event, code) => e2eLog(`quit, code ${code}`))
  process.on('exit', (code) => e2eLog(`exit, code ${code}`))
  app.on('before-quit', (event) => {
    if (!quitting) {
      quitting = true
      e2eLog('before quit')
    }
    if (!foldersClosed) {
      event.preventDefault()
      void closeFolders().then(() => app.quit())
      return
    }
    cleanUp()
  })
})

/** Saves the window's normal bounds 500 ms after the last move or resize, and at once on close. */
function keepWindowBounds(win: BrowserWindow, userData: string): void {
  let timer: NodeJS.Timeout | undefined
  const save = (): void => {
    clearTimeout(timer)
    timer = undefined
    if (win.isDestroyed()) return
    const bounds: WindowBounds = { ...win.getNormalBounds(), maximized: win.isMaximized() }
    try {
      writeFoldersFile(foldersFile(userData), { window: bounds })
    } catch (err) {
      console.warn('Blueprint could not save the window bounds:', err)
    }
  }
  const later = (): void => {
    clearTimeout(timer)
    timer = setTimeout(save, 500)
  }
  win.on('move', later)
  win.on('resize', later)
  win.on('close', save)
}
