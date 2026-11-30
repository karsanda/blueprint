import { expect, type Page, test } from '@playwright/test'
import { folderKey } from '../../src/main/layout/store'
import {
  addFolder,
  folderPage,
  keepKeyTrails,
  launch,
  newFolder,
  probeCall,
  probeText,
  readLog,
  ready,
  shownFolders,
} from './launch'

keepKeyTrails()

/** How wide the shown Folder's page is: the panes' width. */
const paneWidth = (page: Page): Promise<number> => page.evaluate(() => window.innerWidth)

/** Puts the keyboard in a terminal, as clicking into it would. */
async function focusTerminal(page: Page, tabId: string): Promise<void> {
  await probeCall(page, 'focus', tabId)
  await expect(page.locator(`[data-tab="${tabId}"] .xterm-helper-textarea`)).toBeFocused()
}

test('given the sidebar shows, when the Developer hides it, then the panes take its width and the strip stays', async () => {
  const run = await launch()
  await ready(run.page)
  const before = await paneWidth(run.page)
  await run.shell.getByRole('button', { name: 'Hide the sidebar' }).click()
  await expect(run.shell.getByRole('button', { name: 'Show the sidebar' })).toBeVisible()
  await expect(run.shell.getByRole('button', { name: 'Add Folder…' })).toHaveCount(0)
  await expect.poll(() => paneWidth(run.page)).toBe(before + 180)
  // The shown Folder has the keyboard again.
  await expect.poll(() => run.page.evaluate(() => document.hasFocus())).toBe(true)
  await run.shell.getByRole('button', { name: 'Show the sidebar' }).click()
  await expect(run.shell.getByRole('button', { name: 'Add Folder…' })).toBeVisible()
  await expect.poll(() => paneWidth(run.page)).toBe(before)
  await run.app.close()
})

test("given the sidebar is hidden, when a hidden Folder's session needs the Developer, then the strip marks it", async () => {
  const run = await launch()
  await ready(run.page)
  const pageB = await addFolder(run, newFolder())
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await run.shell.getByRole('button', { name: 'Hide the sidebar' }).click()
  const stripLight = run.shell.locator('[data-strip] .bp-light')
  // Only the Folders that do not show count: the first one's session is idle.
  await expect(stripLight).toHaveAttribute('data-status', 'idle')
  await run.page.evaluate(() => window.blueprint.write('claude-1', 'p?'))
  await expect(stripLight).toHaveAttribute('data-status', 'needs-you')
  await expect(stripLight).toHaveAccessibleName('Needs you')
  await run.app.close()
})

test('given the sidebar is hidden, when the Developer reopens Blueprint, then the sidebar is still hidden', async () => {
  const first = await launch()
  await ready(first.page)
  await first.shell.getByRole('button', { name: 'Hide the sidebar' }).click()
  await expect(first.shell.getByRole('button', { name: 'Show the sidebar' })).toBeVisible()
  await first.app.close()
  const second = await launch({ folder: first.folder, home: first.home })
  try {
    await expect(second.shell.getByRole('button', { name: 'Show the sidebar' })).toBeVisible()
    await expect(second.shell.getByRole('button', { name: 'Add Folder…' })).toHaveCount(0)
  } finally {
    await second.app.close()
  }
})

test('given two open Folders, when the Developer presses the key for the second Folder, then the window shows it', async () => {
  const run = await launch()
  await ready(run.page)
  const b = newFolder()
  const pageB = await addFolder(run, b)
  await expect.poll(() => probeText(pageB, 'claude-1')).toContain('claude ready')
  await focusTerminal(pageB, 'claude-1')
  await pageB.keyboard.press('Control+Shift+Digit1')
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await focusTerminal(run.page, 'claude-1')
  await run.page.keyboard.press('Control+Shift+Digit2')
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(b)])
  // No Folder is ninth: nothing changes.
  await pageB.keyboard.press('Control+Shift+Digit9')
  await pageB.keyboard.type('x')
  await expect.poll(() => readLog(run.log, 'claude2.input')).toBe('x')
  expect(await shownFolders(run.app)).toEqual([folderKey(b)])
  expect(readLog(run.log, 'claude.input')).toBe('')
  await run.app.close()
})

test('Ctrl+Shift+B in a terminal hides and shows the sidebar, and its program receives nothing', async () => {
  const run = await launch()
  await ready(run.page)
  await focusTerminal(run.page, 'shell-1')
  await run.page.keyboard.press('Control+Shift+KeyB')
  await expect(run.shell.getByRole('button', { name: 'Show the sidebar' })).toBeVisible()
  await expect(run.page.locator('[data-tab="shell-1"] .xterm-helper-textarea')).toBeFocused()
  await run.page.keyboard.press('Control+Shift+KeyB')
  await expect(run.shell.getByRole('button', { name: 'Hide the sidebar' })).toBeVisible()
  await run.page.keyboard.type('x')
  await expect.poll(() => readLog(run.log, 'fake-shell.input')).toBe('x')
  await run.app.close()
})

test('Ctrl+Shift+O opens the folder picker, and the picked Folder shows', async () => {
  const run = await launch()
  await ready(run.page)
  const b = newFolder()
  await run.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] })
  }, b)
  await focusTerminal(run.page, 'claude-1')
  await run.page.keyboard.press('Control+Shift+KeyO')
  await folderPage(run.app, b)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(b)])
  expect(readLog(run.log, 'claude.input')).toBe('')
  await run.app.close()
})

test('the Folder keys work on the start screen too', async () => {
  const run = await launch({ folder: null })
  const b = newFolder()
  await run.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] })
  }, b)
  await run.shell.getByRole('button', { name: 'Open Folder' }).focus()
  await run.shell.keyboard.press('Control+Shift+KeyB')
  await expect(run.shell.getByRole('button', { name: 'Show the sidebar' })).toBeVisible()
  await run.shell.keyboard.press('Control+Shift+KeyO')
  await folderPage(run.app, b)
  await run.app.close()
})
