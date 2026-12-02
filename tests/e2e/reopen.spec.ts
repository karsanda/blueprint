import { rmSync } from 'node:fs'
import { basename } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { folderKey } from '../../src/main/layout/store'
import {
  addFolder,
  folderPage,
  keepKeyTrails,
  launch,
  type Launched,
  newFolder,
  probeText,
  readLog,
  ready,
  row,
  showFolder,
  shownFolders,
  startAgain,
  typeInto,
} from './launch'

keepKeyTrails()

/** A recent Folder's row in the sidebar. */
function recentRow(shell: Page, folder: string): Locator {
  return shell.locator(`[data-recent="${folder}"]`)
}

/** The Folders the sidebar lists as recent, in order. */
function recentFolders(shell: Page): Promise<(string | null)[]> {
  return shell.locator('[data-recent]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-recent')))
}

/** Closes a Folder from its sidebar row, as the Developer does, confirming when its page asks. */
async function closeFolder(run: Launched, page: Page, folder: string): Promise<void> {
  await row(run.shell, folder).hover()
  await row(run.shell, folder)
    .getByRole('button', { name: `Close ${basename(folder)}`, exact: true })
    .click()
  const dialog = page.getByRole('dialog', { name: `Close ${basename(folder)}?` })
  const gone = async (): Promise<boolean> => (await row(run.shell, folder).count()) === 0
  // A Folder where nothing works closes without asking.
  // The closed Folder's page goes with it.
  const asks = (): Promise<boolean> => dialog.isVisible().catch(() => false)
  await expect.poll(async () => (await gone()) || (await asks())).toBe(true)
  if (!(await gone())) await dialog.getByRole('button', { name: 'Close Folder' }).click()
  await expect(row(run.shell, folder)).toHaveCount(0)
}

test('given the Developer closed a Folder, when they pick it from the recent Folders, then it opens with its layout and conversations', async () => {
  const run = await launch()
  await ready(run.page)
  const pageB = await addFolder(run, newFolder())
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await showFolder(run, run.folder)
  await typeInto(run.page, 'claude-1', 'p')
  await expect.poll(() => readLog(run.log, 'claude.hooks')).toContain('UserPromptSubmit 204')
  // The page saves the conversation with the Folder's layout.
  await run.page.waitForTimeout(1000)
  await closeFolder(run, run.page, run.folder)
  await recentRow(run.shell, run.folder)
    .getByRole('button', { name: basename(run.folder), exact: true })
    .click()
  const again = await folderPage(run.app, run.folder)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await expect.poll(() => probeText(again, 'claude-1')).toContain('resumed')
  const start: { args: string[] } = JSON.parse(readLog(run.log, 'claude3.start').split('\n')[0] ?? '{}')
  expect(start.args).toContain('--resume')
  // An open Folder is not recent.
  await expect(recentRow(run.shell, run.folder)).toHaveCount(0)
  await run.app.close()
})

test('given a recent Folder was deleted, when the sidebar lists the recent Folders, then that Folder is not there', async () => {
  const first = await launch()
  await ready(first.page)
  const b = newFolder()
  const c = newFolder()
  const pageB = await addFolder(first, b)
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  const pageC = await addFolder(first, c)
  await expect.poll(() => probeText(pageC, 'claude-1')).toContain('claude ready')
  await closeFolder(first, pageC, c)
  await showFolder(first, first.folder)
  await closeFolder(first, first.page, first.folder)
  await expect.poll(() => recentFolders(first.shell)).toEqual([first.folder, c])
  await first.app.close()
  rmSync(first.folder, { recursive: true, force: true })
  const second = await launch({ home: first.home, folder: null })
  try {
    await folderPage(second.app, b)
    await expect.poll(() => recentFolders(second.shell)).toEqual([c])
  } finally {
    await second.app.close()
  }
})

test('given a recent Folder, when the Developer takes it out of the list, then the list no longer shows it', async () => {
  const run = await launch()
  await ready(run.page)
  const b = newFolder()
  await addFolder(run, b)
  await closeFolder(run, await folderPage(run.app, b), b)
  await recentRow(run.shell, b).hover()
  await recentRow(run.shell, b)
    .getByRole('button', { name: `Remove ${basename(b)} from the recent Folders` })
    .click()
  await expect(recentRow(run.shell, b)).toHaveCount(0)
  await run.app.close()
})

test('the start screen lists the recent Folders, and one opens with a click', async () => {
  const run = await launch()
  await ready(run.page)
  await closeFolder(run, run.page, run.folder)
  const card = run.shell.getByRole('region', { name: 'Recent' })
  await card.getByRole('button', { name: new RegExp(`^${basename(run.folder)}`) }).click()
  const again = await folderPage(run.app, run.folder)
  await expect.poll(() => probeText(again, 'claude-1')).toContain('claude ready')
  await run.app.close()
})

test('given two open Folders, when the Developer quits and starts Blueprint again, then both open and the last one shown shows', async () => {
  const first = await launch()
  await ready(first.page)
  const b = newFolder()
  const pageB = await addFolder(first, b)
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await showFolder(first, first.folder)
  await first.app.close()
  const second = await launch({ home: first.home, folder: null })
  try {
    const pageA = await folderPage(second.app, first.folder)
    await folderPage(second.app, b)
    await expect.poll(() => shownFolders(second.app)).toEqual([folderKey(first.folder)])
    const rows = await second.shell
      .locator('[data-folder]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-folder')))
    expect(rows).toEqual([folderKey(first.folder), folderKey(b)])
    await expect.poll(() => probeText(pageA, 'claude-1')).toContain('claude ready')
  } finally {
    await second.app.close()
  }
})

test('given Blueprint runs, when the Developer opens a Folder from the command line, then the running window shows it and no second Blueprint starts', async () => {
  const run = await launch()
  await ready(run.page)
  const b = newFolder()
  expect(await startAgain(run, b)).toBe(0)
  await folderPage(run.app, b)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(b)])
  // With no Folder named, the running Blueprint only comes to the front.
  expect(await startAgain(run, null)).toBe(0)
  expect(await shownFolders(run.app)).toEqual([folderKey(b)])
  expect(run.app.windows().filter((p) => p.url().includes('index.html?folder='))).toHaveLength(2)
  await run.app.close()
})
