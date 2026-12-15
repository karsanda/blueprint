import { arch, release, userInfo } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeTheme,
  net,
  protocol,
  screen,
  shell,
  webContents,
} from 'electron'
import type { WindowBounds } from '../shared/api'
import {
  AppearanceService,
  readThemeChoice,
  settingsFile,
  THEME_BACKGROUND,
  writeThemeChoice,
} from './appearance'
import { ZOOM } from '../shared/preferences'
import { about, sourceVersion, systemName } from './about'
import { captureConsole, log, logPath, openLog } from './log'
import { PreferencesService, readPreferences, writePreferences } from './preferences'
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
  // Denying all also keeps the ligatures add-on on its built-in list. Folder pages share this session.
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  win.once('ready-to-show', () => {
    if (start.maximized) win.maximize()
    win.show()
  })
  guardPage(win.webContents, () => false)
  devToolsKey(win.webContents)
  return win
}

function pageUrl(file: string): string {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  return !app.isPackaged && devUrl ? `${devUrl}/${file}` : `blueprint://app/${file}`
}

// `blueprint <folder>` from a terminal: a detached copy gives the prompt back.
const isCopy = takeDetachMarker(process.env)
if (shouldDetach({ packaged: app.isPackaged, stdinIsTTY: process.stdin.isTTY, isCopy })) {
  spawn(process.execPath, detachedArgs(process.argv, process.cwd()), {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, BLUEPRINT_DETACHED: '1' },
  }).unref()
  process.exit(0)
}

const devData = devUserData({
  packaged: app.isPackaged,
  name: app.getName(),
  appData: app.getPath('appData'),
})
if (devData) app.setPath('userData', devData)

// One Blueprint per user data. The e2e tests of two Blueprints on one Folder (#29) skip the lock.
const ownInstance = process.env['BLUEPRINT_E2E'] === '1' && process.env['BLUEPRINT_E2E_OWN_INSTANCE'] === '1'
const firstBlueprint = ownInstance || app.requestSingleInstanceLock()
if (!firstBlueprint) app.quit()

// dockview refuses to pop a pane out of a `file:` page, so the renderer is served from blueprint://app/.
protocol.registerSchemesAsPrivileged([
  { scheme: 'blueprint', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

// No app menu outside macOS: its shortcuts (Ctrl+W, Ctrl+R) would take keys from the terminals. macOS needs
// one for Cmd+C, Cmd+V and Cmd+Q.
let folders: FolderWindow | undefined
Menu.setApplicationMenu(
  process.platform === 'darwin'
    ? Menu.buildFromTemplate(macMenuTemplate(() => void folders?.pickFolder()))
    : null,
)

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
  const version = app.isPackaged ? app.getVersion() : (sourceVersion(__dirname) ?? app.getVersion())
  startLog(app.getPath('userData'), version)
  const rendererDir = join(__dirname, '../renderer')
  protocol.handle('blueprint', (request) => {
    const file = rendererFile(rendererDir, request.url)
    return file ? net.fetch(pathToFileURL(file).toString()) : new Response(null, { status: 404 })
  })
  // Started from the desktop, programs need the login shell's environment to find what a terminal would.
  if (needsLoginEnvironment(process.env)) {
    const login = await loginEnvironment(process.env['SHELL'] || userInfo().shell || '/bin/sh')
    if (login) process.env = mergeEnvironment(process.env, login)
  }
  // With the login shell's environment, as Claude's tabs find it.
  void about(version, process.env).then((found) =>
    log(
      'info',
      found.claude
        ? `Claude Code ${found.claude.version ?? 'version unknown'}, at ${found.claude.path}`
        : 'Claude Code not found',
    ),
  )
  const folder = resolveFolder(process.argv, { packaged: app.isPackaged, cwd: process.cwd() })
  const userData = app.getPath('userData')
  const savedFolders = readFoldersFile(foldersFile(userData))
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
  let onPreferences: ((next: ReturnType<PreferencesService['get']>) => void) | undefined
  const preferences = new PreferencesService(
    readPreferences(settingsFile(userData)),
    (next) => {
      try {
        writePreferences(settingsFile(userData), next)
      } catch (err) {
        console.warn('Blueprint could not save the settings:', err)
      }
    },
    (next) => onPreferences?.(next),
  )
  // The text size is every page's zoom. Chromium keeps one zoom per origin, and all pages share Blueprint's.
  const zoom = (): number => ZOOM[preferences.get().textSize]
  const applyZoom = (): void => {
    for (const contents of webContents.getAllWebContents())
      if (!contents.isDestroyed() && contents.getZoomFactor() !== zoom()) contents.setZoomFactor(zoom())
  }
  app.on('web-contents-created', (_, contents) => {
    contents.on('did-finish-load', () => {
      if (contents.getZoomFactor() !== zoom()) contents.setZoomFactor(zoom())
    })
  })
  // The window comes after the listener and settings file, so every handler exists before any page loads.
  let win: BrowserWindow | undefined
  let reviewDir: ReturnType<typeof createReviewDir> | undefined
  let listener: HookListener | undefined
  let hookDir: ReturnType<typeof createHookDir> | undefined
  let shared: RuntimeShared
  try {
    reviewDir = createReviewDir(userData)
    const l = (listener = await startHookListener((startKey, e) => {
      return folders?.hook(startKey, e)
    }))
    const hd = (hookDir = createHookDir())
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
      notificationsOn: () => preferences.get().notifications,
      claudeArgs: () => preferences.claudeArgs(),
    }
  } catch (err) {
    // A window without status would show Idle while Claude waits, which is worse than no window.
    dialog.showErrorBox('Blueprint could not start', err instanceof Error ? err.message : String(err))
    // The cleanup below is not registered yet.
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
    folderWindow.broadcast('onAppearance', next)
  }
  onPreferences = (next) => {
    applyZoom()
    folderWindow.broadcast('onPreferences', next)
  }
  registerIpc(folderWindow, userData, appearance, {
    get: () => preferences.get(),
    set: (patch) => preferences.set(patch),
    about: async () => ({ ...(await about(version, process.env)), log: logPath() ?? null }),
    showLog: () => {
      const path = logPath()
      if (path) shell.showItemInFolder(path)
    },
  })
  // The shell page loads once the Folders' runtimes are open, so it never shows the start screen for a Folder
  // that is opening.
  const start = foldersToOpen(savedFolders, folder.folder, isDirectory)
  await folderWindow.restore(start.open, start.shown)
  foldersReady(folderWindow)
  void window.loadURL(pageUrl('shell.html'))
  keepWindowBounds(window, userData)
  // Any window, not just the main one: a pop-out may hold the Changes pane.
  app.on('browser-window-focus', () => folderWindow.refreshShownReview())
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
  app.on('window-all-closed', () => {
    e2eLog('all windows closed')
    cleanUp()
    app.quit()
  })
  // Folder pages save their layout with pop-outs still open before anything else closes: a pop-out closed
  // first would dock its pane back. So closing and quitting both wait for closeAll.
  let foldersClosed = false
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

/** This launch's log: the versions, and every warning and error from main and the pages (#121). */
function startLog(userData: string, version: string): void {
  // Under the user data on every system, so each e2e launch keeps its own.
  openLog(join(userData, 'logs'))
  captureConsole()
  const { electron, chrome, node } = process.versions
  log('info', `Blueprint ${version}, Electron ${electron}, Chromium ${chrome}, Node ${node}`)
  log('info', systemName(process.platform, release(), arch()))
  process.on('uncaughtExceptionMonitor', (error) => log('error', 'Uncaught in main:', error))
  process.on('unhandledRejection', (reason) => console.error('Unhandled rejection in main:', reason))
  app.on('web-contents-created', (_, contents) => {
    // Pages print no terminal text: their warnings and errors are Blueprint's own.
    contents.on('console-message', (event) => {
      if (event.level === 'warning' || event.level === 'error')
        log(
          event.level === 'error' ? 'error' : 'warn',
          `Page ${contents.getURL()}: ${event.message} (${event.sourceId}:${event.lineNumber})`,
        )
    })
    contents.on('preload-error', (_event, path, error) => log('error', `Preload ${path} failed:`, error))
    contents.on('render-process-gone', (_event, details) =>
      log('error', `Page ${contents.getURL()} ended: ${details.reason}, code ${details.exitCode}`),
    )
  })
}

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
