import { type ChildProcess, execFile, execFileSync, spawn } from 'node:child_process'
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
  page: Page
  shell: Page
  log: string
  folder: string
  home: string
  started: { args: string[]; env: Record<string, string>; cwd: string }
}

export interface LaunchOptions {
  folder?: string | null
  path?: 'fake' | 'no-claude'
  args?: string[]
  home?: string
  shell?: string
  env?: Record<string, string | undefined>
  /** Skips the one-Blueprint lock, which hands a second launch's Folder to the first and exits (#29). */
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

// Chromium's headless display keeps windows off the desktop; macOS has none. A session bus that doesn't
// exist keeps desktop notifications from the notification daemon.
export const windowsShow = process.env['BLUEPRINT_E2E_HEADED'] === '1' || process.platform !== 'linux'
const headless = windowsShow
  ? []
  : [
      '--ozone-platform=headless',
      `--ozone-override-screen-size=${process.env['BLUEPRINT_E2E_SCREEN'] ?? '1920,1080'}`,
    ]
const noSessionBus = 'unix:path=/nonexistent/blueprint-e2e-bus'

const e2eRoot = (): string => process.env.BLUEPRINT_E2E_ROOT ?? tmpdir()

function definedEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined))
}

// Most launches end well under a second after their quit; on a busy runner some take far longer. All of
// Blueprint's own quit has run by then, so a kill loses nothing: 1 s, not 3, saves minutes per macOS run (#74).
const QUIT_GRACE_MS = 1000

/** Slow exits sampled in this worker. Each costs a few seconds, so only the first few are (#74). */
const SAMPLE_LIMIT = 3
let samples = 0

function runTool(cmd: string, args: string[]): Promise<void> {
  return new Promise<void>((done, fail) => {
    execFile(cmd, args, { timeout: 30_000 }, (error) => (error ? fail(error) : done()))
  })
}

function running(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null
}

/**
 * Records what each thread of a process still running after its quit is doing, so a run shows where its exit
 * waits (#74). CI uploads `quit-samples/`. `spindump` showed the same as `sample` but snapshots the whole system,
 * which made the macOS job take 19 minutes instead of 10. Electron's Breakpad symbols name its frames.
 */
async function sampleSlowExit(pid: number, n: number, record: (line: string) => void): Promise<void> {
  const dir = join(root, 'quit-samples')
  mkdirSync(dir, { recursive: true })
  const base = join(dir, `worker-${process.pid}-app-${n}`)
  writeFileSync(`${base}.test.txt`, `${testTitle()}\n`)
  const file = `${base}.txt`
  const args = [String(pid), '1', '-mayDie', '-file', file]
  try {
    // A signed Electron may refuse `sample` its task port; CI's runner has passwordless sudo.
    await runTool('sample', args).catch(() => runTool('sudo', ['-n', 'sample', ...args]))
    record(`sampled into ${file}`)
  } catch (error) {
    record(`could not sample: ${String(error)}`)
  }
}

let launches = 0

/** This worker's launches, to find any that a test left running (#74). */
let launched: { child: ChildProcess; testId: string | undefined; title: string; n: number }[] = []

/**
 * Ends the apps that earlier tests left running, and records each for the run's summary. A CI macOS dump showed
 * a worker with two such apps still running minutes later, which load the runner (#74).
 */
function endLeftApps(): void {
  const id = testId()
  for (const app of launched) {
    if (app.testId === id || !running(app.child)) continue
    appendFileSync(join(e2eRoot(), 'leaks.tsv'), `${app.title}\n`)
    app.child.kill('SIGKILL')
  }
  launched = launched.filter((app) => app.testId === id && running(app.child))
}

function testTitle(): string {
  try {
    return test.info().titlePath.join(' › ')
  } catch {
    return ''
  }
}

/** One line per quit, read by the global teardown for the run's summary of quit times (#74). */
function recordQuit(ms: number, killed: boolean): void {
  appendFileSync(join(e2eRoot(), 'quits.tsv'), `${ms}\t${killed ? 'killed' : 'exited'}\n`)
}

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

let watched: { run: Launched; n: number; testId: string }[] = []

function testId(): string | undefined {
  try {
    return test.info().testId
  } catch {
    return undefined
  }
}

/** Saves a key trail for each launch of a failed test. Call it once, at the top of the spec file. */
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
    // Electron keeps its user data under XDG_CONFIG_HOME, which may point at the Developer's own.
    XDG_CONFIG_HOME: join(home, '.config'),
    PATH:
      opts.path === 'no-claude' ? noClaudePath() : `${fixtureBin}${delimiter}${process.env['PATH'] ?? ''}`,
    SHELL: opts.shell ?? join(fixtureBin, 'fake-shell'),
    // As if from a terminal, so Blueprint does not read the login shell's environment first.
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
    // macOS ignores HOME and XDG_CONFIG_HOME here; without this, launches there would share one folders.json.
    `--user-data-dir=${join(home, '.config', 'Electron')}`,
    ...headless,
    ...(opts.args ?? []),
  ]
  const app = await electron.launch({ args: [...args, ...(folder ? [folder] : [])], cwd: tmp, env })
  const child = app.process()
  record(`launched, pid ${child.pid}`)
  endLeftApps()
  launched.push({ child, testId: testId(), title: testTitle(), n })
  child.stdout?.on('data', (chunk: Buffer) => record(`stdout: ${chunk.toString().trimEnd()}`))
  child.stderr?.on('data', (chunk: Buffer) => record(`stderr: ${chunk.toString().trimEnd()}`))
  child.on('exit', (code, signal) => record(`exited, code ${code}, signal ${signal}`))
  // On a busy macOS runner the process could stay up to 36 s after Electron's quit, past the test's timeout (#74).
  // Playwright's own close asks the app to quit and then drops its debugger connection mid-quit, which no
  // Developer does. So this quits the app, keeps the connection until the process ends, and only then lets
  // Playwright clean up. Each quit's time goes to the run's summary: whether slow exits remain tells a Playwright
  // cause from Electron's own. A process still there 1 s after Blueprint's quit is killed, as all of
  // Blueprint's own quit has run by then; on macOS the first few are sampled first.
  const close = app.close.bind(app)
  app.close = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return close()
    const exited = new Promise<void>((ended) => child.once('exit', () => ended()))
    let quitAt: number | undefined
    let killed = false
    let kill: NodeJS.Timeout | undefined
    const quitted = (chunk: Buffer): void => {
      if (kill || !chunk.toString().includes('[blueprint] quit, code')) return
      quitAt = Date.now()
      kill = setTimeout(() => {
        void (async () => {
          if (!running(child)) return
          if (process.platform === 'darwin' && child.pid !== undefined && samples < SAMPLE_LIMIT) {
            samples++
            await sampleSlowExit(child.pid, n, record)
          }
          if (!running(child)) return
          killed = true
          record(`still running ${QUIT_GRACE_MS} ms after its quit: killed (#74)`)
          child.kill('SIGKILL')
        })()
      }, QUIT_GRACE_MS)
    }
    child.stdout?.on('data', quitted)
    try {
      // Quit from the next turn, so this call returns before the quit takes the connection down.
      await app
        .evaluate(({ app: electronApp }) => void setTimeout(() => electronApp.quit()))
        .catch(() => undefined)
      await exited
      if (quitAt !== undefined) recordQuit(Date.now() - quitAt, killed)
    } finally {
      clearTimeout(kill)
      child.stdout?.off('data', quitted)
    }
    await close()
  }
  const shell = await pageWhere(app, (url) => url.endsWith('/shell.html'))
  await shell.waitForLoadState('domcontentloaded')
  record('shell page loaded')
  const page = folder && isDirectory(folder) ? await folderPage(app, folder) : shell
  record(page === shell ? 'no Folder page' : 'probe ready')
  const run = { app, page, shell, log, folder: folder ?? '', home, started: { args, env, cwd: tmp } }
  await watchKeys(page).catch((e: unknown) => record(`key trail not started: ${String(e)}`))
  const id = testId()
  // A spec without keepKeyTrails never clears its own, so keep only this test's launches.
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

async function pageWhere(app: ElectronApplication, matches: (url: string) => boolean): Promise<Page> {
  let found: Page | undefined
  await expect
    .poll(() => (found = app.windows().find((p) => matches(p.url()))) !== undefined, { timeout: 15000 })
    .toBe(true)
  return found!
}

/** A hidden page takes `evaluate` only: Playwright's clicks and typing wait for frames it never draws. */
export async function folderPage(app: ElectronApplication, folder: string): Promise<Page> {
  const page = await pageWhere(app, (url) => url.endsWith(`index.html?folder=${folderKey(folder)}`))
  await page.waitForLoadState('domcontentloaded')
  // The probe can come after DOM load, and a hidden page runs no animation frames, so poll by time.
  await page.waitForFunction(() => window.blueprintProbe !== undefined, undefined, {
    polling: 100,
    timeout: 15000,
  })
  return page
}

function electronBinary(): string {
  const dist = join(root, 'node_modules/electron/dist')
  return join(dist, readFileSync(join(root, 'node_modules/electron/path.txt'), 'utf8').trim())
}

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

export function newFolder(): string {
  return mkdtempSync(join(e2eRoot(), 'blueprint-e2e-folder-'))
}

export function row(shell: Page, folder: string): Locator {
  return shell.locator(`[data-folder="${folderKey(folder)}"]`)
}

export function nameButton(shell: Page, folder: string): Locator {
  return row(shell, folder).getByRole('button', {
    name: basename(folder),
    exact: true,
  })
}

export async function showFolder(run: Launched, folder: string): Promise<void> {
  await nameButton(run.shell, folder).click()
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(folder)])
}

export async function addFolder(run: Launched, folder: string): Promise<Page> {
  await run.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] })
  }, folder)
  await run.shell.getByRole('button', { name: 'Add Folder…' }).click()
  return folderPage(run.app, folder)
}

export function popouts(app: ElectronApplication): Page[] {
  return app.windows().filter((p) => p.url().endsWith('/popout.html'))
}

export async function shownFolders(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(({ BrowserWindow, WebContentsView }) =>
    BrowserWindow.getAllWindows()
      .flatMap((w) => w.contentView.children)
      .flatMap((v) => (v instanceof WebContentsView && v.getVisible() ? [v.webContents.getURL()] : []))
      .filter((url) => url.includes('index.html?folder='))
      .map((url) => new URL(url).searchParams.get('folder') ?? ''),
  )
}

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

export async function probeBackground(page: Page, tabId: string): Promise<string | null> {
  return page.evaluate(`(${probe.toString()})().background(${JSON.stringify(tabId)})`)
}

export async function probePalette(page: Page, tabId: string): Promise<Record<string, string> | null> {
  return page.evaluate(`(${probe.toString()})().palette(${JSON.stringify(tabId)})`)
}

export async function probeScroll(
  page: Page,
  tabId: string,
): Promise<{ top: number; rowHeight: number } | null> {
  return page.evaluate(`(${probe.toString()})().scroll(${JSON.stringify(tabId)})`)
}

export async function probeSelection(
  page: Page,
  tabId: string,
): Promise<{ text: string; row: number } | null> {
  return page.evaluate(`(${probe.toString()})().selection(${JSON.stringify(tabId)})`)
}

export async function probeRenders(page: Page, tabId: string): Promise<number> {
  return page.evaluate(`(${probe.toString()})().renders(${JSON.stringify(tabId)})`)
}

export async function probeCall(page: Page, method: 'focus' | 'selectAll', tabId: string): Promise<void> {
  await page.evaluate(`(${probe.toString()})().${method}(${JSON.stringify(tabId)})`)
}

export async function typeInto(page: Page, tabId: string, text: string): Promise<void> {
  await probeCall(page, 'focus', tabId)
  await page.keyboard.type(text)
}

/** Runs git in `dir`, without the Developer's global and system git config. */
export function gitIn(dir: string, ...args: string[]): void {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  }
  execFileSync(
    'git',
    [
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.invalid',
      '-c',
      'commit.gpgsign=false',
      // Background maintenance's lock file would come and go under a test that compares objects.
      '-c',
      'maintenance.auto=false',
      '-c',
      'gc.auto=0',
      ...args,
    ],
    { cwd: dir, stdio: 'ignore', env },
  )
}

export function gitFolder(): string {
  const dir = mkdtempSync(join(e2eRoot(), 'blueprint-e2e-git-'))
  writeFileSync(join(dir, 'notes.txt'), 'notes: first line\nnotes: second line\n')
  writeFileSync(join(dir, 'README.md'), '# Test Folder\n\nA Folder for review tests.\n')
  gitIn(dir, 'init', '-q')
  gitIn(dir, 'add', '-A')
  gitIn(dir, 'commit', '-q', '-m', 'Start')
  return dir
}

/** A Git Folder whose Claude session has sent a prompt, so its Changes count from now. */
export async function launchPrompted(): Promise<Launched> {
  const run = await launch({ folder: gitFolder() })
  await expect.poll(() => probeText(run.page, 'claude-1')).toContain('claude ready')
  await typeInto(run.page, 'claude-1', 'p')
  await expect.poll(() => readLog(run.log, 'claude.hooks')).toContain('UserPromptSubmit 204')
  return run
}

export function changeRow(page: Page, path: string): Locator {
  return page.locator(`[data-tab="changes"] [data-path="${path}"]`)
}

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

/** Runs in the page; `*` marks the active pane. */
function panesNow(): string[] {
  return [...document.querySelectorAll('.dv-groupview')].map(
    (g) =>
      `${g.classList.contains('dv-active-group') ? '*' : ''}${g.querySelector('.dv-active-tab')?.textContent?.trim() ?? '(none)'}`,
  )
}

interface PageNow {
  keyboard: string
  pageFocused?: boolean
  startedAt?: number
  events: string[]
}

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
  const panesOf = (p: Page): Promise<string[]> =>
    p.isClosed()
      ? Promise.resolve(['unknown'])
      : within(p.evaluate(panesNow), (why) => [`unreadable: ${why}`])
  const panes = await panesOf(run.page)
  const popoutPanes = await Promise.all(popouts(run.app).map(panesOf))
  const windows = await within(
    run.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((w) => {
        // Some tests stub a window's isFocused; the prototype's still asks the window.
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
 * Playwright's dragTo starts a native drag session, which hangs a visible Electron window on Wayland, so
 * this fires the HTML5 drag events dockview listens for.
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

/** Exact title: `Shell` is also part of `Shell 2`. */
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

export async function popOut(app: ElectronApplication, page: Page, title: string): Promise<Page> {
  const opened = app.waitForEvent('window')
  await groupWith(page, title).getByRole('button', { name: 'Pane menu' }).click()
  await page.getByRole('menuitem', { name: 'Pop out', exact: true }).click()
  const pop = await opened
  await pop.waitForLoadState('domcontentloaded')
  await expect(pop.locator('.dv-tab', { hasText: title }).first()).toBeVisible()
  // The closed menu stays mounted until the main window's next frame, and no workspace key acts while it
  // is. On macOS that frame can come after the pop-out window has loaded (#59).
  await expect(page.locator('[role="menu"]')).toHaveCount(0)
  return pop
}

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
