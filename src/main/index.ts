import { userInfo } from 'node:os'
import { basename, join } from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, Menu, net, protocol, screen, shell, type WebContents } from 'electron'
import type { WindowBounds } from '../shared/api'
import { detachedArgs, devUserData, shouldDetach, takeDetachMarker } from './detach'
import { e2eLog } from './e2e'
import { loginEnvironment, mergeEnvironment, needsLoginEnvironment } from './environment'
import { resolveFolder } from './folder'
import { macMenuTemplate } from './menu'
import { type IpcDeps, registerIpc } from './ipc'
import { holdFolder, lockFile, releaseFolder } from './layout/lock'
import { initialWindow, layoutFile, readLayout, writeLayout } from './layout/store'
import { isPopoutUrl, rendererFile } from './protocol'
import { NeedsYouNotifier } from './notify'
import { createReviewDir } from './review/git'
import { keptReviewDir } from './review/kept'
import { ReviewService } from './review/service'
import { createHookDir, hookSettings, writeHookSettings } from './status/hooks'
import { type HookListener, startHookListener } from './status/listener'
import { StatusRelay } from './status/relay'
import { TerminalManager } from './terminal/manager'

/** Where the window opens: the Folder's saved bounds when they are still on a display, the default otherwise. */
function createWindow(start: ReturnType<typeof initialWindow>): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    ...start.bounds,
    title: 'Blueprint',
    backgroundColor: '#163b6a',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  // Blueprint asks for no browser permissions. Denying them also keeps the ligatures add-on on its built-in list.
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  win.once('ready-to-show', () => {
    if (start.maximized) win.maximize()
    win.show()
  })
  // The only window Blueprint opens is a pane's pop-out page, guarded like the main window.
  guardWindow(win.webContents, (url) => isPopoutUrl(url, win.webContents.getURL()))
  // A pop-out window loads its own page once, and nothing after it.
  win.webContents.on('did-create-window', (child, { url: page }) => {
    let loaded = false
    guardWindow(
      child.webContents,
      () => false,
      (url) => {
        if (loaded || url !== page) return false
        loaded = true
        return true
      },
    )
  })
  if (!app.isPackaged) {
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') {
        win.webContents.toggleDevTools()
        event.preventDefault()
      }
    })
  }
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl)
  else void win.loadURL('blueprint://app/index.html')
  return win
}

/**
 * Keeps a window on Blueprint's page: a page it navigated to would get the terminal API. It navigates
 * only where `mayNavigate` allows. Links (such as OSC 8 links in terminal output) open in the Developer's
 * browser instead, and no window opens unless `mayOpen` allows its URL.
 */
function guardWindow(
  contents: WebContents,
  mayOpen: (url: string) => boolean,
  mayNavigate: (url: string) => boolean = () => false,
): void {
  contents.on('will-navigate', (event) => {
    if (!mayNavigate(event.url)) event.preventDefault()
  })
  contents.setWindowOpenHandler(({ url }) => {
    if (mayOpen(url)) return { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: '#163b6a' } }
    if (isWebUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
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

// dockview refuses to pop a pane out of a `file:` page, so the renderer is served from blueprint://app/.
protocol.registerSchemesAsPrivileged([
  { scheme: 'blueprint', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])

// No app menu on Ubuntu: its shortcuts (Ctrl+W closes, Ctrl+R reloads) would take keys from the terminals.
// macOS gets a small standard one, for Cmd+C, Cmd+V and Cmd+Q.
Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate(macMenuTemplate()) : null)

void app.whenReady().then(async () => {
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
  // Another Blueprint that opened the Folder first keeps its conversations, its review and its layout file.
  const userData = app.getPath('userData')
  const holdsFolder = folder.folder ? holdFolder(userData, folder.folder) : false
  // The window is created after the listener and settings file exist, so every handler is
  // there before the renderer loads.
  let win: BrowserWindow | undefined
  const send = (channel: string, ...args: unknown[]): void => {
    if (win && !win.webContents.isDestroyed()) win.webContents.send(channel, ...args)
  }
  const relay = new StatusRelay(
    (tabId, signal) => send('status:signal', tabId, signal),
    undefined,
    (tabId, conversation) => send('claude:conversation', tabId, conversation),
  )
  let reviewDir: ReturnType<typeof createReviewDir> | undefined
  let review: ReviewService
  let listener: HookListener | undefined
  let hookDir: ReturnType<typeof createHookDir> | undefined
  try {
    reviewDir = createReviewDir(userData)
    review = new ReviewService(
      reviewDir.dir,
      (state) => send('review:update', state),
      (overlaps) => send('review:overlaps', overlaps),
    )
    // Waits only for the review store to open, at most 8 seconds. The first snapshot runs in the background,
    // so a slow Git does not hold back the window.
    await review.setFolder(
      folder.folder,
      folder.folder && holdsFolder ? keptReviewDir(userData, folder.folder) : undefined,
    )
    listener = await startHookListener((startKey, e) => {
      // The status goes out first: the review may hold the reply while it takes a snapshot.
      relay.hook(startKey, e)
      return review.hook(startKey, e)
    })
    hookDir = createHookDir()
  } catch (err) {
    // A window without status would show Idle while Claude waits, which is worse than no window.
    dialog.showErrorBox('Blueprint could not start', err instanceof Error ? err.message : String(err))
    // The cleanup below is not registered yet, so remove what was already made.
    void listener?.close()
    hookDir?.remove()
    reviewDir?.remove()
    app.quit()
    return
  }
  const saved = folder.folder ? readLayout(layoutFile(userData, folder.folder))?.window : undefined
  win = createWindow(
    initialWindow(
      saved,
      screen.getAllDisplays().map((d) => d.workArea),
    ),
  )
  const manager = new TerminalManager({
    data: (tabId, data) => send('terminal:data', tabId, data),
    exit: (tabId, exit) => send('terminal:exit', tabId, exit),
  })
  const deps: IpcDeps = {
    folder,
    holdsFolder,
    manager,
    relay,
    sendConversation: (tabId, conversation) => send('claude:conversation', tabId, conversation),
    review,
    // The ipc module swaps in the Folder the Developer picks, so the notifier reads it through deps.
    notifier: new NeedsYouNotifier(
      win,
      () => basename(deps.folder.folder ?? ''),
      (tabId) => send('status:focus', tabId),
    ),
    hookSettingsFor: (startKey) =>
      writeHookSettings(hookDir.dir, startKey, hookSettings(deps.hookUrlFor(startKey), listener.token)),
    hookUrlFor: (startKey) => `${listener.url}/${startKey}`,
  }
  registerIpc(win, deps, userData)
  // Bounds go with the layout: only the Blueprint that holds the Folder saves them.
  keepWindowBounds(win, () => (deps.holdsFolder ? deps.folder.folder : null), userData)
  // Any Blueprint window coming to the front refreshes the review: a pop-out may hold the Changes pane.
  app.on('browser-window-focus', () => void review.refresh())
  // Both events fire on quit, so the cleanup runs once.
  let cleaned = false
  const cleanUp = (): void => {
    manager.close()
    if (cleaned) return
    cleaned = true
    if (deps.folder.folder && deps.holdsFolder)
      releaseFolder(lockFile(userData, deps.folder.folder), process.pid)
    void listener.close()
    relay.close()
    hookDir.remove()
    review.close()
    reviewDir.remove()
  }
  // No terminal outlives the window: quitting ends every Claude session and shell.
  app.on('window-all-closed', () => {
    e2eLog('all windows closed')
    cleanUp()
    app.quit()
  })
  // Quit (Cmd+Q on macOS) closes the windows in the system's order, pop-outs first there. A pop-out that
  // closes docks its pane back before the main window saves the layout, so the pop-out would not come back.
  // So the main window closes first; it closes its pop-outs, and the last window to close quits.
  let closingMain = false
  app.on('will-quit', () => e2eLog('will quit'))
  // On macOS CI the process sometimes stays after will-quit: these show how far its exit got (#74).
  app.on('quit', (_event, code) => e2eLog(`quit, code ${code}`))
  process.on('exit', (code) => e2eLog(`exit, code ${code}`))
  app.on('before-quit', (event) => {
    e2eLog('before quit')
    if (!closingMain && win && !win.isDestroyed() && BrowserWindow.getAllWindows().length > 1) {
      closingMain = true
      event.preventDefault()
      win.once('closed', () => {
        for (const other of BrowserWindow.getAllWindows()) other.close()
      })
      win.close()
      return
    }
    cleanUp()
  })
})

/** Saves the window's normal bounds 500 ms after the last move or resize, and at once on close. */
function keepWindowBounds(
  win: BrowserWindow,
  folder: () => string | null | undefined,
  userData: string,
): void {
  let timer: NodeJS.Timeout | undefined
  const save = (): void => {
    clearTimeout(timer)
    timer = undefined
    const open = folder()
    if (!open || win.isDestroyed()) return
    const bounds: WindowBounds = { ...win.getNormalBounds(), maximized: win.isMaximized() }
    try {
      writeLayout(layoutFile(userData, open), open, { window: bounds })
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

function isWebUrl(url: string): boolean {
  try {
    const { protocol: scheme } = new URL(url)
    return scheme === 'https:' || scheme === 'http:'
  } catch {
    return false
  }
}
