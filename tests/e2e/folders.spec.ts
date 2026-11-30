import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { type ElectronApplication, expect, type Locator, type Page, test } from '@playwright/test'
import { folderKey, layoutFile } from '../../src/main/layout/store'
import type { ReviewState } from '../../src/shared/api'
import {
  addFolder,
  folderPage,
  gitFolder,
  keepKeyTrails,
  lastReview,
  launch,
  type Launched,
  popOut,
  probeRenders,
  probeSize,
  probeText,
  readLog,
  ready,
  shownFolders,
  shownNotifications,
  stubDesktop,
  typeInto,
  watchReview,
} from './launch'

keepKeyTrails()

const ELSEWHERE = 'This Folder is open in another Blueprint window, so a new conversation started.'

function lines(text: string): string[] {
  return text.trim().split('\n').filter(Boolean)
}

/** A fresh empty Folder in the run's directory. */
function newFolder(): string {
  return mkdtempSync(join(process.env.BLUEPRINT_E2E_ROOT ?? tmpdir(), 'blueprint-e2e-folder-'))
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The pid of each start a fake program logged in `file`. */
function pidsIn(log: string, file: string): number[] {
  return lines(readLog(log, file)).map((l): number => JSON.parse(l).pid)
}

/** A Folder's row in the sidebar. */
function row(shell: Page, folder: string): Locator {
  return shell.locator(`[data-folder="${folderKey(folder)}"]`)
}

/** The button in a Folder's row that shows it, named by the Folder's name. */
function nameButton(shell: Page, folder: string): Locator {
  return row(shell, folder).getByRole('button', {
    name: basename(folder),
    exact: true,
  })
}

/** The light in a Folder's row, which shows the most urgent status of its Claude sessions. */
function light(shell: Page, folder: string): Locator {
  return row(shell, folder).locator('.bp-light')
}

/** Shows an open Folder from the sidebar, as the Developer does. */
async function showFolder(run: Launched, folder: string): Promise<void> {
  await nameButton(run.shell, folder).click()
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(folder)])
}

/** A tab by its exact title: `Shell` is also part of `Shell 2`. */
function tab(page: Page, title: string): Locator {
  return page.locator('.dv-tab', { hasText: new RegExp(`^\\s*${title}\\s*$`) })
}

/** Renames a shell tab as the Developer does: double-click its title, type the name, Enter. */
async function rename(page: Page, from: string, to: string): Promise<void> {
  await tab(page, from).locator('.dv-default-tab-content, .bp-tab-name').first().dblclick()
  const field = page.getByRole('textbox', { name: 'Shell name' })
  await expect(field).toBeFocused()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(to)
  await page.keyboard.press('Enter')
  await expect(field).toHaveCount(0)
}

function paths(state: ReviewState | undefined): [string, boolean][] | undefined {
  return state?.kind === 'changes'
    ? state.changes.map((c): [string, boolean] => [c.path, c.by.length > 0])
    : undefined
}

/** The highest `tick<n>` a terminal shows, or 0. */
function highestTick(text: string): number {
  return Math.max(0, ...[...text.matchAll(/tick(\d+)/g)].map((m) => Number(m[1])))
}

/** A Claude tab's status as its pane shows it; read by evaluate, so it works on a hidden Folder's page. */
function statusOf(page: Page, tabId: string): Promise<string | null> {
  return page.evaluate(
    (id) => document.querySelector(`[data-tab="${id}"]`)?.getAttribute('data-status') ?? null,
    tabId,
  )
}

/** Two open Folders, the second one shown; the first one's Claude has started. */
async function hiddenFirst(): Promise<{ run: Launched; b: string }> {
  const run = await launch()
  await ready(run.page)
  const b = newFolder()
  const pageB = await addFolder(run, b)
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  return { run, b }
}

test('given two open Folders, when a Claude session in the hidden one needs the Developer, then the sidebar marks that Folder as Needs you', async () => {
  const { run, b } = await hiddenFirst()
  await run.page.evaluate(() => window.blueprint.write('claude-1', 'p?'))
  await expect(light(run.shell, run.folder)).toHaveAttribute('data-status', 'needs-you')
  await expect(nameButton(run.shell, run.folder)).toHaveAccessibleDescription(/^Needs you/)
  await expect(light(run.shell, b)).toHaveAttribute('data-status', 'idle')
  await run.app.close()
})

test('given two open Folders, when a Claude session in the hidden one starts working, then the sidebar marks that Folder as working', async () => {
  const { run } = await hiddenFirst()
  await run.page.evaluate(() => window.blueprint.write('claude-1', 'p'))
  await expect(light(run.shell, run.folder)).toHaveAttribute('data-status', 'working')
  await run.app.close()
})

test('a Folder whose Claude session ended shows no light in the sidebar', async () => {
  const { run, b } = await hiddenFirst()
  await expect(light(run.shell, run.folder)).toHaveAttribute('data-status', 'idle')
  await run.page.evaluate(() => window.blueprint.write('claude-1', '~'))
  await expect(light(run.shell, run.folder)).toHaveCount(0)
  await expect(light(run.shell, b)).toHaveAttribute('data-status', 'idle')
  await run.app.close()
})

test('given a Folder is open, when the Developer adds another Folder, then the window shows it with a Claude session there', async () => {
  const run = await launch()
  await expect.poll(() => probeText(run.page, 'claude-1')).toContain('claude ready')
  const b = newFolder()
  const pageB = await addFolder(run, b)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(b)])
  await expect(run.shell.getByRole('banner')).toContainText(b)
  await expect(nameButton(run.shell, b)).toHaveAttribute('aria-current', 'true')
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  const start: { cwd: string } = JSON.parse(lines(readLog(run.log, 'claude2.start'))[0] ?? '{}')
  expect(start.cwd).toBe(b)
  await run.app.close()
})

test('given two open Folders, when the Developer shows the first again, then its tabs and their output are as they were', async () => {
  const run = await launch()
  const pageA = run.page
  await expect.poll(() => probeText(pageA, 'claude-1')).toContain('claude ready')
  // Any fit after the start has reached the program.
  await pageA.waitForTimeout(300)
  const now = async () => ({
    tabs: await pageA.evaluate(() =>
      [...document.querySelectorAll('.dv-tab')].map((t) => t.textContent?.trim()),
    ),
    text: await probeText(pageA, 'claude-1'),
    size: await probeSize(pageA, 'claude-1'),
    starts: lines(readLog(run.log, 'claude.start')),
    sizes: lines(readLog(run.log, 'claude.size')),
  })
  const before = await now()
  const pageB = await addFolder(run, newFolder())
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await showFolder(run, run.folder)
  await pageA.waitForTimeout(300)
  expect(await now()).toEqual(before)
  await run.app.close()
})

test('given a shell runs a program in one Folder, when the Developer shows another Folder, then the program keeps running', async () => {
  const run = await launch({ shell: '/bin/sh' })
  const pageA = run.page
  await expect.poll(() => probeText(pageA, 'shell-1')).toMatch(/\$/)
  await typeInto(pageA, 'shell-1', 'i=0; while [ $i -lt 600 ]; do i=$((i+1)); echo tick$i; sleep 0.1; done')
  await pageA.keyboard.press('Enter')
  await expect.poll(async () => highestTick(await probeText(pageA, 'shell-1'))).toBeGreaterThan(0)
  await addFolder(run, newFolder())
  const shown = highestTick(await probeText(pageA, 'shell-1'))
  await run.shell.waitForTimeout(2500)
  expect(highestTick(await probeText(pageA, 'shell-1'))).toBeGreaterThanOrEqual(shown + 10)
  await run.app.close()
})

/** Whether the pop-out window is visible, asked of main: a hidden Folder's page still reports `visible`. */
function popoutVisible(app: ElectronApplication): Promise<boolean[]> {
  return app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((w) => w.webContents.getURL().endsWith('popout.html'))
      .map((w) => w.isVisible()),
  )
}

test("given a Folder has a popped-out pane, when the Developer shows another Folder, then that pane's window hides until its Folder shows again", async () => {
  const run = await launch()
  const pageA = run.page
  await ready(pageA)
  const pop = await popOut(run.app, pageA, 'Shell')
  expect(await popoutVisible(run.app)).toEqual([true])
  await addFolder(run, newFolder())
  await expect.poll(() => popoutVisible(run.app)).toEqual([false])
  await showFolder(run, run.folder)
  await expect.poll(() => popoutVisible(run.app)).toEqual([true])
  const before = await probeRenders(pageA, 'shell-1')
  await pop.keyboard.type('f')
  await expect.poll(() => probeRenders(pageA, 'shell-1')).toBeGreaterThan(before)
  await run.app.close()
})

test('given a pop-out is minimized, when the window lays out its Folder again, then the pop-out stays minimized', async () => {
  const run = await launch()
  await ready(run.page)
  await popOut(run.app, run.page, 'Shell')
  const minimized = await run.app.evaluate(async ({ BrowserWindow }) => {
    const pop = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('popout.html'))
    pop?.minimize()
    await new Promise((r) => setTimeout(r, 500))
    return pop?.isMinimized() ?? false
  })
  test.skip(!minimized, 'this display does not minimize a window')
  // A resize lays the Folder out again, and so does showing it.
  await run.app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().endsWith('popout.html'))
    win?.setSize(win.getSize()[0] - 40, win.getSize()[1])
  })
  await showFolder(run, run.folder)
  await run.shell.waitForTimeout(500)
  const still = await run.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((w) => w.webContents.getURL().endsWith('popout.html'))
      .map((w) => w.isMinimized()),
  )
  expect(still).toEqual([true])
  await run.app.close()
})

/** Whether the pop-out window is minimized, asked of main. */
function popoutMinimized(app: ElectronApplication): Promise<boolean[]> {
  return app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((w) => w.webContents.getURL().endsWith('popout.html'))
      .map((w) => w.isMinimized()),
  )
}

test('given a pop-out is minimized, when the Developer shows another Folder and back, then the pop-out is still minimized', async () => {
  const run = await launch()
  await ready(run.page)
  await popOut(run.app, run.page, 'Shell')
  await run.app.evaluate(({ BrowserWindow }) => {
    const pop = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('popout.html'))
    if (!pop) throw new Error('No pop-out window')
    // A desktop cannot bring back minimized a window that was hidden: GNOME and macOS leave it hidden, with no
    // Dock or taskbar entry. So a minimized pop-out is never hidden.
    const hide = pop.hide.bind(pop)
    pop.hide = () => {
      globalThis.popoutHidden = true
      hide()
    }
    pop.minimize()
  })
  await expect.poll(() => popoutMinimized(run.app)).toEqual([true])
  await addFolder(run, newFolder())
  await showFolder(run, run.folder)
  await run.shell.waitForTimeout(500)
  expect(await popoutMinimized(run.app)).toEqual([true])
  expect(await run.app.evaluate(() => globalThis.popoutHidden ?? false)).toBe(false)
  await run.app.close()
})

test("given a hidden Folder's pop-out is minimized, when the Developer brings it back, then its Folder shows", async () => {
  const run = await launch()
  await ready(run.page)
  await popOut(run.app, run.page, 'Shell')
  await run.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.webContents.getURL().endsWith('popout.html'))
      ?.minimize(),
  )
  await expect.poll(() => popoutMinimized(run.app)).toEqual([true])
  const b = newFolder()
  await addFolder(run, b)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(b)])
  // As a click on its Dock or taskbar entry does.
  await run.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.webContents.getURL().endsWith('popout.html'))
      ?.restore(),
  )
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await expect.poll(() => popoutVisible(run.app)).toEqual([true])
  await run.app.close()
})

test("given a hidden Folder's pop-out was shown by something else, when the window lays out again, then it hides", async () => {
  const run = await launch()
  await ready(run.page)
  await popOut(run.app, run.page, 'Shell')
  const b = newFolder()
  await addFolder(run, b)
  await expect.poll(() => popoutVisible(run.app)).toEqual([false])
  // As focusing a session in the pop-out does, after a click on its notification.
  await run.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.webContents.getURL().endsWith('popout.html'))
      ?.show(),
  )
  await expect.poll(() => popoutVisible(run.app)).toEqual([true])
  await showFolder(run, b)
  await expect.poll(() => popoutVisible(run.app)).toEqual([false])
  await showFolder(run, run.folder)
  await expect.poll(() => popoutVisible(run.app)).toEqual([true])
  await run.app.close()
})

test('given an open Folder, when the Developer adds it again, then System shows it and opens no second copy', async () => {
  const run = await launch()
  await expect.poll(() => probeText(run.page, 'claude-1')).toContain('claude ready')
  const pageB = await addFolder(run, newFolder())
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await addFolder(run, run.folder)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  expect(run.app.windows().filter((p) => p.url().includes('index.html?folder='))).toHaveLength(2)
  await expect(run.shell.locator('[data-folder]')).toHaveCount(2)
  // A second copy would have started its Claude by now.
  await run.shell.waitForTimeout(500)
  expect(lines(readLog(run.log, 'claude.instances'))).toHaveLength(2)
  await run.app.close()
})

test('two Folders whose tabs share ids each get their own keys, status and Changes', async () => {
  const run = await launch({ folder: gitFolder() })
  const pageA = run.page
  await expect.poll(() => probeText(pageA, 'claude-1')).toContain('claude ready')
  const pageB = await addFolder(run, gitFolder())
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await watchReview(pageA)
  await watchReview(pageB)

  await typeInto(pageB, 'claude-1', 'x')
  await expect.poll(() => readLog(run.log, 'claude2.input')).toContain('x')
  expect(readLog(run.log, 'claude.input')).not.toContain('x')

  await typeInto(pageB, 'claude-1', 'p')
  await expect(pageB.locator('[data-tab="claude-1"]')).toHaveAttribute('data-status', 'working')
  expect(await statusOf(pageA, 'claude-1')).toBe('idle')

  await typeInto(pageB, 'claude-1', 'w')
  await expect.poll(async () => paths(await lastReview(pageB))).toEqual([['claude2-1.txt', true]])
  expect(paths(await lastReview(pageA)) ?? []).toEqual([])
  expect(await statusOf(pageA, 'claude-1')).toBe('idle')
  await run.app.close()
})

test('a Folder page cannot show another Folder', async () => {
  const run = await launch()
  const b = newFolder()
  const pageB = await addFolder(run, b)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(b)])
  await pageB.evaluate((id) => window.blueprint.showFolder(id), folderKey(run.folder))
  await run.shell.waitForTimeout(500)
  expect(await shownFolders(run.app)).toEqual([folderKey(b)])
  await run.app.close()
})

test('quitting with two Folders saves both layouts and leaves no terminal', async () => {
  const run = await launch()
  const pageA = run.page
  await expect.poll(() => probeText(pageA, 'shell-1')).toContain('fake-shell ready')
  // A Folder whose layout never changed may have no file to save, so each gets a name of its own.
  await rename(pageA, 'Shell', 'one')
  const b = newFolder()
  const pageB = await addFolder(run, b)
  await expect.poll(() => probeText(pageB, 'shell-1')).toContain('fake-shell ready')
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await rename(pageB, 'Shell', 'two')
  const pids = [
    ...pidsIn(run.log, 'claude.start'),
    ...pidsIn(run.log, 'claude2.start'),
    ...pidsIn(run.log, 'fake-shell.start'),
  ]
  expect(pids).toHaveLength(4)
  const userData = await run.app.evaluate(({ app }) => app.getPath('userData'))
  await run.app.close()
  for (const [folder, name] of [
    [run.folder, 'one'],
    [b, 'two'],
  ] as const) {
    const saved: { dockview?: unknown } = JSON.parse(readFileSync(layoutFile(userData, folder), 'utf8'))
    expect(saved.dockview).toBeDefined()
    expect(JSON.stringify(saved.dockview)).toContain(`"title":"${name}"`)
  }
  await expect.poll(() => pids.some(alive), { timeout: 3000 }).toBe(false)
})

test('closing the window with two Folders saves both layouts, pop-outs included, ends every terminal and quits', async () => {
  const run = await launch()
  const pageA = run.page
  await ready(pageA)
  await expect.poll(() => probeText(pageA, 'shell-1')).toContain('fake-shell ready')
  await rename(pageA, 'Shell', 'one')
  await popOut(run.app, pageA, 'one')
  const b = newFolder()
  const pageB = await addFolder(run, b)
  await expect.poll(() => probeText(pageB, 'shell-1')).toContain('fake-shell ready')
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await rename(pageB, 'Shell', 'two')
  const pids = [
    ...pidsIn(run.log, 'claude.start'),
    ...pidsIn(run.log, 'claude2.start'),
    ...pidsIn(run.log, 'fake-shell.start'),
  ]
  expect(pids).toHaveLength(4)
  const userData = await run.app.evaluate(({ app }) => app.getPath('userData'))
  const child = run.app.process()
  const exited = new Promise((resolve) => child.once('exit', resolve))
  // On Ubuntu there is no app menu: closing the window is how the Developer quits.
  const closed = await run.app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('/shell.html'))
    win?.close()
    return win !== undefined
  })
  expect(closed).toBe(true)
  let timer: NodeJS.Timeout | undefined
  try {
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve('still running after 10 s'), 10_000)
    })
    expect(await Promise.race([exited, late])).toBe(0)
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null) child.kill()
  }
  const saved = (folder: string): { panels?: unknown; popoutGroups?: { data: { views: string[] } }[] } =>
    JSON.parse(readFileSync(layoutFile(userData, folder), 'utf8')).dockview ?? {}
  expect(JSON.stringify(saved(run.folder).panels)).toContain('"title":"one"')
  expect(saved(run.folder).popoutGroups?.map((g) => g.data.views)).toEqual([['shell-1']])
  expect(JSON.stringify(saved(b).panels)).toContain('"title":"two"')
  await expect.poll(() => pids.some(alive), { timeout: 3000 }).toBe(false)
})

test('a Folder another Blueprint holds starts new conversations there and says why', async () => {
  const first = await launch()
  await expect.poll(() => probeText(first.page, 'claude-1')).toContain('claude ready')
  await typeInto(first.page, 'claude-1', 'p')
  await expect.poll(() => readLog(first.log, 'claude.hooks')).toContain('UserPromptSubmit 204')
  // The first Blueprint saves the conversation with its layout.
  await first.page.waitForTimeout(1000)
  const second = await launch({ home: first.home })
  try {
    const page = await addFolder(second, first.folder)
    await expect(page.getByRole('status').filter({ hasText: ELSEWHERE })).toBeVisible()
  } finally {
    await second.app.close()
    await first.app.close()
  }
})

test('closing a Folder lets another Blueprint resume its conversation there', async () => {
  const first = await launch()
  await ready(first.page)
  const pageB = await addFolder(first, newFolder())
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await showFolder(first, first.folder)
  await typeInto(first.page, 'claude-1', 'p')
  await expect.poll(() => readLog(first.log, 'claude.hooks')).toContain('UserPromptSubmit 204')
  // The first Blueprint saves the conversation with the Folder's layout.
  await first.page.waitForTimeout(1000)
  await closeFolderRow(first.shell, first.folder)
  await first.page
    .getByRole('dialog', { name: `Close ${basename(first.folder)}?` })
    .getByRole('button', { name: 'Close Folder' })
    .click()
  await expect(row(first.shell, first.folder)).toHaveCount(0)
  const second = await launch({ home: first.home })
  try {
    const page = await addFolder(second, first.folder)
    await expect.poll(() => probeText(page, 'claude-1')).toContain('resumed')
    await expect(page.getByRole('status').filter({ hasText: ELSEWHERE })).toHaveCount(0)
    await expect.poll(() => readLog(second.log, 'claude2.start')).not.toBe('')
    const start: { args: string[] } = JSON.parse(lines(readLog(second.log, 'claude2.start'))[0] ?? '{}')
    expect(start.args).toContain('--resume')
  } finally {
    await second.app.close()
    await first.app.close()
  }
})

/** Closes a Folder from its sidebar row, as the Developer does: hover the row, click its close button. */
async function closeFolderRow(shell: Page, folder: string): Promise<void> {
  await row(shell, folder).hover()
  await row(shell, folder)
    .getByRole('button', { name: `Close ${basename(folder)}`, exact: true })
    .click()
}

/** The pids of the first Folder's Claude and shell. */
function aPids(run: Launched): number[] {
  return [...pidsIn(run.log, 'claude.start'), ...pidsIn(run.log, 'fake-shell.start')]
}

/** Two Folders where A shows and its Claude works, so closing A asks first. */
async function workingFolderA(): Promise<{ run: Launched; b: string; dialog: Locator; pids: number[] }> {
  const run = await launch()
  await ready(run.page)
  await expect.poll(() => probeText(run.page, 'shell-1')).toContain('fake-shell ready')
  // Taken before B starts its own shell, which logs in the same file.
  const pids = aPids(run)
  const b = newFolder()
  const pageB = await addFolder(run, b)
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await showFolder(run, run.folder)
  await typeInto(run.page, 'claude-1', 'p')
  await expect.poll(() => statusOf(run.page, 'claude-1')).toBe('working')
  await closeFolderRow(run.shell, run.folder)
  const dialog = run.page.getByRole('dialog', { name: `Close ${basename(run.folder)}?` })
  await expect(dialog).toContainText('Claude is still working.')
  return { run, b, dialog, pids }
}

test('given Claude works in the shown Folder, when the Developer closes it and confirms, then its programs end and another open Folder shows', async () => {
  const { run, b, dialog, pids } = await workingFolderA()
  expect(pids).toHaveLength(2)
  await dialog.getByRole('button', { name: 'Close Folder' }).click()
  await expect.poll(() => pids.some(alive), { timeout: 3000 }).toBe(false)
  await expect(row(run.shell, run.folder)).toHaveCount(0)
  await expect(run.shell.locator('[data-folder]')).toHaveCount(1)
  await expect(row(run.shell, b)).toHaveCount(1)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(b)])
  await expect.poll(() => run.page.isClosed()).toBe(true)
  await run.app.close()
})

test('Keep it leaves a working Folder open', async () => {
  const { run, dialog } = await workingFolderA()
  const claude = pidsIn(run.log, 'claude.start')
  await dialog.getByRole('button', { name: 'Keep it' }).click()
  await expect(dialog).toHaveCount(0)
  await run.shell.waitForTimeout(500)
  await expect(row(run.shell, run.folder)).toHaveCount(1)
  expect(claude.some(alive)).toBe(true)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await run.app.close()
})

test('a working Folder whose page tried to navigate away still asks before it closes', async () => {
  const run = await launch()
  await ready(run.page)
  await typeInto(run.page, 'claude-1', 'p')
  await expect.poll(() => statusOf(run.page, 'claude-1')).toBe('working')
  // As a file dropped on a pane does: the page starts a navigation, and the page guard cancels it.
  await run.page.evaluate(() => location.assign('https://example.invalid/'))
  await run.page.waitForTimeout(500)
  await closeFolderRow(run.shell, run.folder)
  // Read by evaluate: Playwright's locators wait for the cancelled navigation to finish, which it never does.
  await expect
    .poll(() => run.page.evaluate(() => document.querySelector('[role="dialog"]')?.textContent ?? ''))
    .toContain(`Close ${basename(run.folder)}?`)
  expect(await run.page.evaluate(() => document.querySelector('[role="dialog"]')?.textContent)).toContain(
    'Claude is still working.',
  )
  await run.app.close()
})

test('closing a Folder where nothing works closes it at once', async () => {
  const run = await launch()
  await ready(run.page)
  await expect.poll(() => probeText(run.page, 'shell-1')).toContain('fake-shell ready')
  const pids = aPids(run)
  const b = newFolder()
  const pageB = await addFolder(run, b)
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  const shown: string[][] = []
  const sampling = { on: true }
  const sampled = (async () => {
    while (sampling.on) {
      shown.push(await shownFolders(run.app))
      await run.shell.waitForTimeout(25)
    }
  })()
  await closeFolderRow(run.shell, run.folder)
  await expect(row(run.shell, run.folder)).toHaveCount(0)
  await expect.poll(() => pids.some(alive), { timeout: 3000 }).toBe(false)
  await run.shell.waitForTimeout(300)
  sampling.on = false
  await sampled
  expect(shown.length).toBeGreaterThan(0)
  expect(shown.flat()).not.toContain(folderKey(run.folder))
  expect(await shownFolders(run.app)).toEqual([folderKey(b)])
  await run.app.close()
})

test('given a Folder is closing, when the Developer adds it again, then it opens again once it has closed', async () => {
  const run = await launch()
  await ready(run.page)
  await addFolder(run, newFolder())
  // The page takes 1.5 s to close, as one whose layout saves slowly might.
  await run.app.evaluate(({ webContents }, key) => {
    const page = webContents.getAllWebContents().find((w) => w.getURL().endsWith(`index.html?folder=${key}`))
    if (!page) throw new Error('No Folder page')
    const close = page.close.bind(page)
    page.close = (opts) => {
      globalThis.folderClosingSince ??= Date.now()
      setTimeout(() => close(opts), 1500)
    }
  }, folderKey(run.folder))
  await closeFolderRow(run.shell, run.folder)
  await expect.poll(() => run.app.evaluate(() => globalThis.folderClosingSince !== undefined)).toBe(true)
  await run.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] })
  }, run.folder)
  await run.shell.getByRole('button', { name: 'Add Folder…' }).click()
  await expect.poll(() => run.page.isClosed()).toBe(true)
  await expect(row(run.shell, run.folder)).toHaveCount(1)
  const again = await folderPage(run.app, run.folder)
  await expect.poll(() => probeText(again, 'claude-1')).toContain('claude ready')
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await run.app.close()
})

test('a Folder whose page failed to load still closes from the sidebar', async () => {
  const run = await launch()
  await ready(run.page)
  await expect.poll(() => probeText(run.page, 'shell-1')).toContain('fake-shell ready')
  const pids = aPids(run)
  expect(pids).toHaveLength(2)
  const pageB = await addFolder(run, newFolder())
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  // As in a broken build: the page's file is missing, so a page that cannot answer loads in its place.
  await run.app.evaluate(async ({ webContents }, key) => {
    const page = webContents.getAllWebContents().find((w) => w.getURL().endsWith(`index.html?folder=${key}`))
    if (!page) throw new Error('No Folder page')
    await page.loadURL('blueprint://app/missing.html').catch(() => undefined)
  }, folderKey(run.folder))
  await closeFolderRow(run.shell, run.folder)
  await expect(row(run.shell, run.folder)).toHaveCount(0)
  await expect.poll(() => pids.some(alive), { timeout: 3000 }).toBe(false)
  await run.app.close()
})

test('a Folder whose page crashed still closes from the sidebar', async () => {
  const run = await launch()
  await ready(run.page)
  await expect.poll(() => probeText(run.page, 'shell-1')).toContain('fake-shell ready')
  const pids = aPids(run)
  expect(pids).toHaveLength(2)
  const b = newFolder()
  const pageB = await addFolder(run, b)
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  const crashed = (): Promise<boolean | undefined> =>
    run.app.evaluate(
      ({ webContents }, key) =>
        webContents
          .getAllWebContents()
          .find((w) => w.getURL().endsWith(`index.html?folder=${key}`))
          ?.isCrashed(),
      folderKey(run.folder),
    )
  await run.app.evaluate(({ webContents }, key) => {
    webContents
      .getAllWebContents()
      .find((w) => w.getURL().endsWith(`index.html?folder=${key}`))
      ?.forcefullyCrashRenderer()
  }, folderKey(run.folder))
  await expect.poll(crashed).toBe(true)
  await expect(light(run.shell, run.folder)).toHaveCount(0)
  await expect(light(run.shell, b)).toHaveAttribute('data-status', 'idle')
  await closeFolderRow(run.shell, run.folder)
  await expect(row(run.shell, run.folder)).toHaveCount(0)
  await expect.poll(() => pids.some(alive), { timeout: 3000 }).toBe(false)
  await run.app.close()
})

test('closing the last Folder brings back the start screen', async () => {
  const run = await launch()
  await ready(run.page)
  await closeFolderRow(run.shell, run.folder)
  await expect(run.shell.locator('[data-folder]')).toHaveCount(0)
  await expect(run.shell.getByRole('button', { name: 'Open Folder' })).toBeVisible()
  expect(await shownFolders(run.app)).toEqual([])
  const next = newFolder()
  await run.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] })
  }, next)
  await run.shell.getByRole('button', { name: 'Open Folder' }).click()
  const page = await folderPage(run.app, next)
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(next)])
  await run.app.close()
})

test('a closed Folder keeps its layout', async () => {
  const run = await launch()
  await ready(run.page)
  await rename(run.page, 'Shell', 'dev server')
  await addFolder(run, newFolder())
  await closeFolderRow(run.shell, run.folder)
  await expect(row(run.shell, run.folder)).toHaveCount(0)
  const again = await addFolder(run, run.folder)
  await expect(tab(again, 'dev server')).toBeVisible()
  await run.app.close()
})

test("given a hidden Folder's session needs the Developer, when the Developer clicks its notification, then System shows that Folder and focuses that session", async () => {
  const { run } = await hiddenFirst()
  await stubDesktop(run.app, { focused: false })
  await run.page.evaluate(() => window.blueprint.write('claude-1', 'p?'))
  await expect.poll(async () => (await shownNotifications(run.app)).length).toBe(1)
  expect((await shownNotifications(run.app))[0]?.body).toContain(basename(run.folder))
  await run.app.evaluate(() => globalThis.shown?.[0]?.emit('click'))
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await expect
    .poll(() =>
      run.page.evaluate(() => document.activeElement?.closest('[data-tab]')?.getAttribute('data-tab')),
    )
    .toBe('claude-1')
  await run.app.close()
})

test("clicking the notification of a session in a hidden Folder's pop-out shows the Folder and brings the pop-out forward", async () => {
  const run = await launch()
  await ready(run.page)
  const pop = await popOut(run.app, run.page, 'Claude')
  await pop.evaluate(() => {
    window.focusCalls = 0
    const focus = window.focus.bind(window)
    window.focus = () => {
      window.focusCalls = (window.focusCalls ?? 0) + 1
      focus()
    }
  })
  const pageB = await addFolder(run, newFolder())
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await expect.poll(() => popoutVisible(run.app)).toEqual([false])
  await stubDesktop(run.app, { focused: false })
  await run.page.evaluate(() => window.blueprint.write('claude-1', 'p?'))
  await expect.poll(async () => (await shownNotifications(run.app)).length).toBe(1)
  await run.app.evaluate(() => globalThis.shown?.[0]?.emit('click'))
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await expect.poll(() => popoutVisible(run.app)).toEqual([true])
  await expect.poll(() => pop.evaluate(() => window.focusCalls)).toBeGreaterThan(0)
  await run.app.close()
})
