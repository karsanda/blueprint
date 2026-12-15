import { expect, type Page, test } from '@playwright/test'
import { folderKey } from '../../src/main/layout/store'
import {
  addFolder,
  keepKeyTrails,
  launch,
  newFolder,
  probeCall,
  probeText,
  shownFolders,
  typeInto,
} from './launch'

keepKeyTrails()

const keyboardTab = (page: Page): Promise<string | null | undefined> =>
  page.evaluate(() => document.activeElement?.closest('[data-tab]')?.getAttribute('data-tab'))

async function needsYou(page: Page, tabId: string): Promise<void> {
  await expect.poll(() => probeText(page, tabId)).toContain('claude ready')
  await typeInto(page, tabId, 'p?')
  await expect(page.locator(`[data-tab="${tabId}"]`)).toHaveAttribute('data-status', 'needs-you')
}

test('given sessions in two Folders need the Developer, when they press Ctrl+Shift+Y, then the one that waited longest takes the keyboard, and the next press the other', async () => {
  const run = await launch()
  await needsYou(run.page, 'claude-1')
  const other = newFolder()
  const otherPage = await addFolder(run, other)
  await needsYou(otherPage, 'claude-1')
  await probeCall(otherPage, 'focus', 'shell-1')

  await otherPage.keyboard.press('Control+Shift+KeyY')
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await expect.poll(() => keyboardTab(run.page)).toBe('claude-1')

  await run.page.keyboard.press('Control+Shift+KeyY')
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(other)])
  await expect.poll(() => keyboardTab(otherPage)).toBe('claude-1')
  await run.app.close()
})

test('given a session that needs the Developer is behind a zoomed pane, when they press Ctrl+Shift+Y, then its pane comes back with the keyboard in it', async () => {
  const run = await launch()
  await needsYou(run.page, 'claude-1')
  await probeCall(run.page, 'focus', 'shell-1')
  await run.page.keyboard.press('Control+Shift+KeyZ')
  await expect(run.page.locator('[data-tab="claude-1"]')).toBeHidden()

  await run.page.keyboard.press('Control+Shift+KeyY')
  await expect(run.page.locator('[data-tab="claude-1"]')).toBeVisible()
  await expect.poll(() => keyboardTab(run.page)).toBe('claude-1')
  await run.app.close()
})

test('given no session needs the Developer, when they press Ctrl+Shift+Y, then the keyboard stays where it is', async () => {
  const run = await launch()
  await expect.poll(() => probeText(run.page, 'claude-1')).toContain('claude ready')
  await probeCall(run.page, 'focus', 'shell-1')
  await run.page.keyboard.press('Control+Shift+KeyY')
  // The key reaches main and back before this second key, so a move would show by now.
  await run.page.keyboard.press('Control+Shift+KeyY')
  await expect.poll(() => keyboardTab(run.page)).toBe('shell-1')
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await run.app.close()
})
