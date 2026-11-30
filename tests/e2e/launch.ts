import { execFileSync, spawn } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import {
  _electron as electron,
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test'
import { folderKey } from '../../src/main/layout/store'
import type { ReviewState } from '../../src/shared/api'
import type { TerminalProbe } from '../../src/shared/probe'

export interface Launched {
  app: ElectronApplication
  /** The first Folder's page, or the shell page when no Folder opened. */
  page: Page
  /** The window's own page: the header, and the start screen when no Folder is open. */
  shell: Page
  log: string
  folder: string
  /** The home (and with it the user data) this launch used. */
  home: string
  /** What started the app, for `startAgain`: Electron's arguments before the Folder, and the environment. */
  started: { args: string[]; env: Record<string, string>; cwd: string }
}

export interface LaunchOptions {
  /** The Folder argument. Defaults to a fresh temp dir; `null` passes no Folder. */
  folder?: string | null
  /** `fake` puts the fake `claude` first on PATH; `no-claude` leaves any `claude` off PATH. */
  path?: 'fake' | 'no-claude'
  args?: string[]
  /** Reuse the home of an earlier launch, and with it the user data. Defaults to a fresh one. */
  home?: string
  /** The Developer's shell (`SHELL`). Defaults to the fake shell. */
  shell?: string
  /** Variables to set, or with `undefined` to remove, in the app's environment. */
  env?: Record<string, string | undefined>
  /**
   * Skips the one-Blueprint lock, for the tests of two Blueprints on one Folder (#29): without it, a second
   * launch with the same home hands its Folder to the first and exits.
   */
  ownInstance?: boolean
}

const root = resolve(__dirname, '../..')
const fixtureBin = join(root, 'tests/e2e/fixtures/bin')

function noClaudePath(): string {
  const dirs = [dirname(process.execPath), '/usr/bin', '/bin']
  const found = dirs.find((d) => existsSync(join(d, 'claude')))
  if (found) throw new Error(`Cannot test a missing claude: ${found} has one`)
  return dirs.join(delimiter)
}

/**
 * Tests stay off the Developer's desktop. On Linux, Chromium's headless display draws every window
 * without showing it (BLUEPRINT_E2E_HEADED=1 shows them, for debugging); macOS has no such display, so
 * there the windows show. A session bus that doesn't exist keeps desktop notifications from reaching the
 * notification daemon.
 */
export const windowsShow = process.env['BLUEPRINT_E2E_HEADED'] === '1' || process.platform !== 'linux'
const headless = windowsShow
  ? []
  : [
      '--ozone-platform=headless',
      `--ozone-override-screen-size=${process.env['BLUEPRINT_E2E_SCREEN'] ?? '1920,1080'}`,
    ]
const noSessionBus = 'unix:path=/nonexistent/blueprint-e2e-bus'

/** Where a run's temp dirs go: the run directory its global setup made, or the system's. */
const e2eRoot = (): string => process.env.BLUEPRINT_E2E_ROOT ?? tmpdir()

function definedEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined))
}

let launches = 0

/**
 * A log of one launch in the test's output folder, `app-<n>.log`: each step of the start, and what the app
 * prints. CI keeps the output folder of a failed run, so a launch that hangs leaves a trail.
 */
function launchLog(n: number): (line: string) => void {
  let file: string
  try {
    file = test.info().outputPath(`app-${n}.log`)
  } catch {
    // Called outside a test: nowhere to keep it.
    return () => undefined
  }
  mkdirSync(dirname(file), { recursive: true })
  const start = Date.now()
  return (line) => appendFileSync(file, `${String(Date.now() - start).padStart(6)} ms  ${line}\n`)
}

/** The running test's launches, each with the number of its app log, for keepKeyTrails. */
let watched: { run: Launched; n: number; testId: string }[] = []

function testId(): string | undefined {
  try {
    return test.info().testId
  } catch {
    return undefined
  }
}

/**
 * Makes each failed test in the calling spec file print and save a key trail for each of its launches, as
 * `key-trail-<n>.txt` beside `app-<n>.log` (#59). Call it once, at the top of the spec file.
 */
export function keepKeyTrails(): void {
  // oxlint-disable-next-line no-empty-pattern -- Playwright needs the fixtures argument destructured.
  test.afterEach(async ({}, info) => {
    const mine = watched.filter((w) => w.testId === info.testId)
    watched = watched.filter((w) => w.testId !== info.testId)
    if (info.status === info.expectedStatus) return
    for (const { run, n } of mine) await saveKeyTrail(run, n)
  })
}

export async function launch(opts: LaunchOptions = {}): Promise<Launched> {
  const tmp = mkdtempSync(join(e2eRoot(), 'blueprint-e2e-'))
  const log = mkdtempSync(join(tmp, 'log-'))
  const home = opts.home ?? mkdtempSync(join(tmp, 'home-'))
  const folder = opts.folder === undefined ? mkdtempSync(join(tmp, 'folder-')) : opts.folder
  const env: Record<string, string> = {
    ...definedEnv(process.env),
    HOME: home,
    // Electron keeps its user data under XDG_CONFIG_HOME, which the Developer's environment points at their own.
    XDG_CONFIG_HOME: join(home, '.config'),
    PATH:
      opts.path === 'no-claude' ? noClaudePath() : `${fixtureBin}${delimiter}${process.env['PATH'] ?? ''}`,
    SHELL: opts.shell ?? join(fixtureBin, 'fake-shell'),
    // Started as from a terminal, so Blueprint does not read the login shell's environment first.
    TERM: 'xterm-256color',
    BLUEPRINT_E2E: '1',
    BLUEPRINT_TEST_LOG: log,
    DBUS_SESSION_BUS_ADDRESS: noSessionBus,
    ...(opts.ownInstance ? { BLUEPRINT_E2E_OWN_INSTANCE: '1' } : {}),
  }
  for (const [key, value] of Object.entries(opts.env ?? {})) {
    if (value === undefined) delete env[key]
    else env[key] = value
  }
  const n = ++launches
  const record = launchLog(n)
  record(`launching, at ${new Date().toISOString()}`)
  const args = [
    join(root, 'out/main/index.js'),
    '--no-sandbox',
    // Each launch keeps its user data under its own home, as XDG_CONFIG_HOME gives on Linux. macOS ignores
    // HOME and XDG_CONFIG_HOME here, so without this every launch there would share one folders.json, and
    // with it the window's size.
    `--user-data-dir=${join(home, '.config', 'Electron')}`,
    ...headless,
    ...(opts.args ?? []),
  ]
  const app = await electron.launch({ args: [...args, ...(folder ? [folder] : [])], cwd: tmp, env })
  const child = app.process()
  record(`launched, pid ${child.pid}`)
  child.stdout?.on('data', (chunk: Buffer) => record(`stdout: ${chunk.toString().trimEnd()}`))
  child.stderr?.on('data', (chunk: Buffer) => record(`stderr: ${chunk.toString().trimEnd()}`))
  child.on('exit', (code, signal) => record(`exited, code ${code}, signal ${signal}`))
  const shell = await pageWhere(app, (url) => url.endsWith('/shell.html'))
  await shell.waitForLoadState('domcontentloaded')
  record('shell page loaded')
  const page = folder && isDirectory(folder) ? await folderPage(app, folder) : shell
  record(page === shell ? 'no Folder page' : 'probe ready')
  const run = { app, page, shell, log, folder: folder ?? '', home, started: { args, env, cwd: tmp } }
  await watchKeys(page).catch((e: unknown) => record(`key trail not started: ${String(e)}`))
  const id = testId()
  // Only this test's launches stay: a spec without keepKeyTrails never clears its own.
  watched = id === undefined ? [] : [...watched.filter((w) => w.testId === id), { run, n, testId: id }]
  return run
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** The page whose URL `matches`, once Playwright has it. A page's URL is blank until it starts loading. */
async function pageWhere(app: ElectronApplication, matches: (url: string) => boolean): Promise<Page> {
  let found: Page | undefined
  await expect
    .poll(() => (found = app.windows().find((p) => matches(p.url()))) !== undefined, { timeout: 15000 })
    .toBe(true)
  return found!
}

/**
 * The page of an open Folder, once its probe is installed. A hidden Folder's page takes `evaluate` only:
 * Playwright's clicks and typing wait for frames a hidden page never draws.
 */
export async function folderPage(app: ElectronApplication, folder: string): Promise<Page> {
  const page = await pageWhere(app, (url) => url.endsWith(`index.html?folder=${folderKey(folder)}`))
  await page.waitForLoadState('domcontentloaded')
  // The renderer installs the probe when its script runs, which can be after the DOM is loaded. A hidden
  // page runs no animation frames, so this polls by time.
  await page.waitForFunction(() => window.blueprintProbe !== undefined, undefined, {
    polling: 100,
    timeout: 15000,
  })
  return page
}

/** The Electron binary Playwright starts. */
function electronBinary(): string {
  const dist = join(root, 'node_modules/electron/dist')
  return join(dist, readFileSync(join(root, 'node_modules/electron/path.txt'), 'utf8').trim())
}

/**
 * Starts Blueprint again as a terminal would, with the launch's arguments, environment and user data, on
 * `folder` (none when null), and gives its exit code once it exits, or null if it still runs after 15 s.
 */
export async function startAgain(run: Launched, folder: string | null): Promise<number | null> {
  const child = spawn(electronBinary(), [...run.started.args, ...(folder ? [folder] : [])], {
    cwd: run.started.cwd,
    env: run.started.env,
    stdio: 'ignore',
  })
  let timer: NodeJS.Timeout | undefined
  try {
    return await new Promise<number | null>((settle) => {
      child.once('exit', (code) => settle(code))
      timer = setTimeout(() => settle(null), 15_000)
    })
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null) child.kill()
  }
}

/** A fresh empty Folder in the run's directory. */
export function newFolder(): string {
  return mkdtempSync(join(e2eRoot(), 'blueprint-e2e-folder-'))
}

/** A Folder's row in the sidebar. */
export function row(shell: Page, folder: string): Locator {
  return shell.locator(`[data-folder="${folderKey(folder)}"]`)
}

/** The button in a Folder's row that shows it, named by the Folder's name. */
export function nameButton(shell: Page, folder: string): Locator {
  return row(shell, folder).getByRole('button', {
    name: basename(folder),
    exact: true,
  })
}

/** Shows an open Folder from the sidebar, as the Developer does. */
export async function showFolder(run: Launched, folder: string): Promise<void> {
  await nameButton(run.shell, folder).click()
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(folder)])
}

/** Adds a Folder from the sidebar as the Developer does, and gives its page. */
export async function addFolder(run: Launched, folder: string): Promise<Page> {
  // The folder picker answers `folder` at once.
  await run.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] })
  }, folder)
  await run.shell.getByRole('button', { name: 'Add Folder…' }).click()
  return folderPage(run.app, folder)
}

/** The pop-out windows' pages. */
export function popouts(app: ElectronApplication): Page[] {
  return app.windows().filter((p) => p.url().endsWith('/popout.html'))
}

/** The `folderKey` of each Folder whose view is visible: the shown one, or none on the start screen. */
export async function shownFolders(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(({ BrowserWindow, WebContentsView }) =>
    BrowserWindow.getAllWindows()
      .flatMap((w) => w.contentView.children)
      .flatMap((v) => (v instanceof WebContentsView && v.getVisible() ? [v.webContents.getURL()] : []))
      .filter((url) => url.includes('index.html?folder='))
      .map((url) => new URL(url).searchParams.get('folder') ?? ''),
  )
}

/** A file the fake programs wrote, or '' when it doesn't exist yet. */
export function readLog(log: string, file: string): string {
  try {
    return readFileSync(join(log, file), 'utf8')
  } catch {
    return ''
  }
}

function probe(): TerminalProbe {
  const p = window.blueprintProbe
  if (!p) throw new Error('No e2e probe: is BLUEPRINT_E2E=1 set?')
  return p
}

export async function probeText(page: Page, tabId: string): Promise<string> {
  return page.evaluate(`(${probe.toString()})().text(${JSON.stringify(tabId)})`)
}

export async function probeSize(page: Page, tabId: string): Promise<{ cols: number; rows: number } | null> {
  return page.evaluate(`(${probe.toString()})().size(${JSON.stringify(tabId)})`)
}

/** The background of a tab's terminal colour theme. */
export async function probeBackground(page: Page, tabId: string): Promise<string | null> {
  return page.evaluate(`(${probe.toString()})().background(${JSON.stringify(tabId)})`)
}

/** Frames a tab's terminal drew since the first call for it, which starts the count at 0. */
export async function probeRenders(page: Page, tabId: string): Promise<number> {
  return page.evaluate(`(${probe.toString()})().renders(${JSON.stringify(tabId)})`)
}

export async function probeCall(page: Page, method: 'focus' | 'selectAll', tabId: string): Promise<void> {
  await page.evaluate(`(${probe.toString()})().${method}(${JSON.stringify(tabId)})`)
}

/** Focuses a tab's terminal and types into it like the Developer would. */
export async function typeInto(page: Page, tabId: string, text: string): Promise<void> {
  await probeCall(page, 'focus', tabId)
  await page.keyboard.type(text)
}

/** A temp Folder in a Git repository, with `notes.txt` and `README.md` committed. */
export function gitFolder(): string {
  const dir = mkdtempSync(join(e2eRoot(), 'blueprint-e2e-git-'))
  writeFileSync(join(dir, 'notes.txt'), 'notes: first line\nnotes: second line\n')
  writeFileSync(join(dir, 'README.md'), '# Test Folder\n\nA Folder for review tests.\n')
  // The Developer's global and system git config stay out of the test's own git calls.
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  }
  const git = (...args: string[]): void => {
    execFileSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.invalid',
        '-c',
        'commit.gpgsign=false',
        // No maintenance in the background: its lock file would come and go under a test that compares objects.
        '-c',
        'maintenance.auto=false',
        '-c',
        'gc.auto=0',
        ...args,
      ],
      { cwd: dir, stdio: 'ignore', env },
    )
  }
  git('init', '-q')
  git('add', '-A')
  git('commit', '-q', '-m', 'Start')
  return dir
}

/** Collects every review update on `window.reviewStates` and shows the Changes pane for This turn. */
export async function watchReview(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.reviewStates = []
    window.blueprint.onReviewUpdate((state) => window.reviewStates?.push(state))
    window.blueprint.setReviewView({
      range: 'turn',
      visible: true,
      tabId: null,
    })
  })
}

export async function lastReview(page: Page): Promise<ReviewState | undefined> {
  return page.evaluate(() => window.reviewStates?.at(-1))
}

/**
 * Starts a record, on `window.keyTrail`, of where focus goes and where it leaves from, where each key and
 * mouse button lands, and when the window gains or loses focus. launch starts it on every launch, and
 * saveKeyTrail reads it back when a test fails (#59).
 */
async function watchKeys(page: Page): Promise<void> {
  await page.evaluate(() => {
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page, so it lives in this function.
    const where = (target: EventTarget | null): string => {
      if (!(target instanceof Element)) {
        if (target === window) return 'window'
        return target === document ? 'document' : (target?.constructor.name ?? 'nothing')
      }
      const tag = `${target.tagName.toLowerCase()}${target.classList[0] ? `.${target.classList[0]}` : ''}`
      const onTab = target.closest('.dv-tab')
      if (onTab) return `${tag} on tab "${onTab.textContent?.trim()}"`
      const panel = target.closest('[data-tab]')?.getAttribute('data-tab')
      return panel ? `${tag} in ${panel}` : tag
    }
    const events: string[] = []
    window.keyTrail = { events, where, startedAt: Date.now() }
    const start = performance.now()
    const add = (line: string): void => {
      events.push(`${(performance.now() - start).toFixed(0).padStart(6)} ms  ${line}`)
    }
    for (const type of ['focusin', 'keydown', 'mousedown', 'mouseup']) {
      window.addEventListener(
        type,
        (e) => add(`${type} ${where(e.target)}${e instanceof KeyboardEvent ? ` key ${e.key}` : ''}`),
        true,
      )
    }
    // A blur that leads nowhere fires no focusin, only this.
    window.addEventListener(
      'focusout',
      (e) => add(`focusout ${where(e.target)} to ${where(e.relatedTarget)}`),
      true,
    )
    for (const type of ['focus', 'blur']) {
      window.addEventListener(type, (e) => {
        if (e.target === window) add(`window ${type}`)
      })
    }
  })
}

/** In the page: each pane's active tab, `*` marking the active pane. */
function panesNow(): string[] {
  return [...document.querySelectorAll('.dv-groupview')].map(
    (g) =>
      `${g.classList.contains('dv-active-group') ? '*' : ''}${g.querySelector('.dv-active-tab')?.textContent?.trim() ?? '(none)'}`,
  )
}

/** What saveKeyTrail reads from the page; only `keyboard` and `events` when the page cannot answer. */
interface PageNow {
  keyboard: string
  pageFocused?: boolean
  startedAt?: number
  events: string[]
}

/** A promise's value, or `fallback`'s when it rejects (given its error's first line) or takes over 3 s. */
async function within<T>(promise: Promise<T>, fallback: (why: string) => T): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<T>((settle) => {
    timer = setTimeout(() => settle(fallback('no answer in 3 s')), 3000)
  })
  try {
    return await Promise.race([
      promise.catch((e: unknown) =>
        fallback((e instanceof Error ? e.message : String(e)).split('\n')[0] ?? ''),
      ),
      late,
    ])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Prints, and saves as `key-trail-<n>.txt` in the test's output folder, what tells where a failed test's
 * keys went in the launch whose log is `app-<n>.log`: the record since watchKeys, where the keyboard is now,
 * which windows have focus, and what each fake program received (#59).
 */
async function saveKeyTrail(run: Launched, n: number): Promise<void> {
  const now = await within<PageNow>(
    run.page.isClosed()
      ? Promise.reject(new Error('closed before the test failed'))
      : run.page.evaluate(() => ({
          keyboard: window.keyTrail?.where(document.activeElement) ?? 'not watched',
          pageFocused: document.hasFocus(),
          startedAt: window.keyTrail?.startedAt,
          events: window.keyTrail?.events ?? [],
        })),
    (why) => ({ keyboard: `page unreadable: ${why}`, events: [] }),
  )
  // dockview marks the pane with the keyboard dv-active-group, in whichever window it is.
  const panesOf = (p: Page): Promise<string[]> =>
    p.isClosed()
      ? Promise.resolve(['unknown'])
      : within(p.evaluate(panesNow), (why) => [`unreadable: ${why}`])
  const panes = await panesOf(run.page)
  const popoutPanes = await Promise.all(popouts(run.app).map(panesOf))
  const windows = await within(
    run.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((w) => {
        // Some tests replace a window's isFocused with a stub; the prototype's still asks the window.
        const focused = BrowserWindow.prototype.isFocused.call(w)
        const stubbed = Object.hasOwn(w, 'isFocused') ? ' (isFocused stubbed)' : ''
        return `${w.id} "${w.getTitle()}"${focused ? ' focused' : ''}${stubbed}${w.isVisible() ? ' visible' : ''}`
      }),
    ),
    (why) => [`app unreadable: ${why}`],
  )
  // Every fake that started writes <name>.start; one that received nothing has no <name>.input.
  const inputs = readdirSync(run.log)
    .filter((f) => f.endsWith('.start'))
    .map((f) => f.slice(0, -'.start'.length))
    .toSorted()
    .map((name) => {
      const input = readLog(run.log, `${name}.input`)
      return `  ${name}: ${input ? JSON.stringify(input) : 'nothing'}`
    })
  // Wall-clock time, to line the trail up with app-<n>.log, whose first line has it too.
  const at = now.startedAt === undefined ? '' : `, at ${new Date(now.startedAt).toISOString()}`
  const text = [
    `Key trail of app-${n}.log (#59)`,
    '',
    'Now:',
    `  keyboard: ${now.keyboard}`,
    `  page has focus: ${now.pageFocused ?? 'unknown'}`,
    `  active tab of each pane, * for the active pane: ${panes.join(' | ')}`,
    ...popoutPanes.map((p, i) => `  in pop-out window ${i + 1}: ${p.join(' | ')}`),
    `  windows: ${windows.join('; ')}`,
    '',
    `Since the launch${at}:`,
    ...now.events.map((e) => `  ${e}`),
    '',
    'What each fake program received:',
    ...(inputs.length ? inputs : ['  no fake program started']),
    '',
  ].join('\n')
  writeFileSync(test.info().outputPath(`key-trail-${n}.txt`), text)
  console.log(text)
}

/**
 * Drags a tab onto a point of the page with the HTML5 drag events dockview listens for.
 * Playwright's dragTo starts a native drag session, which hangs a visible Electron window on Wayland.
 */
export async function dropTab(page: Page, title: string, x: number, y: number): Promise<void> {
  const fire = (type: string, at: 'tab' | 'point') =>
    page.evaluate(
      (e) => {
        const dragged = [...document.querySelectorAll('.dv-tab')].find(
          (t) => t.textContent?.trim() === e.title,
        )
        if (!dragged) throw new Error(`No tab ${e.title}`)
        window.dragData ??= new DataTransfer()
        const r = dragged.getBoundingClientRect()
        const [cx, cy] = e.at === 'tab' ? [r.x + 5, r.y + 5] : [e.x, e.y]
        const el = e.at === 'tab' ? dragged : document.elementFromPoint(e.x, e.y)
        el?.dispatchEvent(
          new DragEvent(e.type, {
            bubbles: true,
            cancelable: true,
            clientX: cx,
            clientY: cy,
            dataTransfer: window.dragData,
          }),
        )
        if (e.type === 'dragend') window.dragData = undefined
      },
      { title, type, at, x, y },
    )
  await fire('dragstart', 'tab')
  for (const type of ['dragenter', 'dragover', 'dragover', 'drop']) {
    await page.waitForTimeout(50)
    await fire(type, 'point')
  }
  await fire('dragend', 'tab')
}

/** A tab by its exact title: `Shell` is also part of `Shell 2`. */
export function tab(page: Page, title: string): Locator {
  return page.locator('.dv-tab', { hasText: new RegExp(`^\\s*${title}\\s*$`) })
}

export function groupWith(page: Page, title: string): Locator {
  return page.locator('.dv-groupview', { has: tab(page, title) })
}

export async function ready(page: Page): Promise<void> {
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await expect.poll(() => probeText(page, 'shell-1')).toContain('ready')
}

/** Pops out the pane holding `title` from its Pane menu, and gives back the new window. */
export async function popOut(app: ElectronApplication, page: Page, title: string): Promise<Page> {
  const opened = app.waitForEvent('window')
  await groupWith(page, title).getByRole('button', { name: 'Pane menu' }).click()
  await page.getByRole('menuitem', { name: 'Pop out', exact: true }).click()
  const pop = await opened
  await pop.waitForLoadState('domcontentloaded')
  await expect(pop.locator('.dv-tab', { hasText: title }).first()).toBeVisible()
  // The closed menu stays mounted, and drawn, until the main window's next frame, and no workspace key acts
  // while it is. On macOS that frame can come after the pop-out window has loaded (#59).
  await expect(page.locator('[role="menu"]')).toHaveCount(0)
  return pop
}

/** Stubs what the desktop does: whether the window is in front, and what the Notification shows. */
export async function stubDesktop(
  app: ElectronApplication,
  opts: { focused: boolean; supported?: boolean },
): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow, Notification }, { focused, supported }) => {
      const windows = BrowserWindow.getAllWindows()
      const win = windows.find((w) => w.webContents.getURL().endsWith('/shell.html'))
      if (!win) throw new Error('No window')
      globalThis.shown = []
      globalThis.windowCalls = []
      // A pop-out is a second window, and Electron finds the focused one by asking each.
      for (const w of windows) w.isFocused = () => focused
      const focus = win.focus.bind(win)
      win.focus = () => {
        globalThis.windowCalls?.push('focus')
        focus()
      }
      Notification.isSupported = () => supported
      Notification.prototype.show = function (this: Electron.Notification) {
        globalThis.shown?.push(this)
      }
    },
    { focused: opts.focused, supported: opts.supported ?? true },
  )
}

export async function shownNotifications(
  app: ElectronApplication,
): Promise<{ title: string; body: string }[]> {
  return app.evaluate(() => (globalThis.shown ?? []).map((n) => ({ title: n.title, body: n.body })))
}
