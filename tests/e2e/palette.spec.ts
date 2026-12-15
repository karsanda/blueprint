import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, popOut, probeCall, readLog, ready } from './launch'

const paletteKey = 'Control+Shift+P'

/** Exact title: `Shell` is also part of `Shell 2`. */
function tab(page: Page, title: string): Locator {
  return page.locator('.dv-tab', { hasText: new RegExp(`^\\s*${title}\\s*$`) })
}

function groupWith(page: Page, title: string): Locator {
  return page.locator('.dv-groupview', { has: tab(page, title) })
}

const palette = (page: Page) => page.getByRole('dialog')
const options = (page: Page) => palette(page).getByRole('option')

/** Opens the palette and waits for its field to take the keyboard. */
async function openPalette(page: Page): Promise<void> {
  await page.keyboard.press(paletteKey)
  await expect(palette(page).getByRole('combobox', { name: 'Action' })).toBeFocused()
}

test('given a Folder shows, when the Developer picks New shell from the palette, then a new shell opens in the pane they were in', async () => {
  const { app, page } = await launch()
  await ready(page)
  await probeCall(page, 'focus', 'shell-1')
  await openPalette(page)
  await expect(palette(page)).toBeVisible()
  await page.keyboard.type('new shell')
  await page.keyboard.press('Enter')
  await expect(palette(page)).toBeHidden()
  await expect(groupWith(page, 'Shell').locator('.dv-tab.dv-active-tab')).toHaveText('Shell 2')
  await app.close()
})

test('given a Folder shows, when the Developer opens the palette, then New shell shows its key, Ctrl+Shift+T', async () => {
  const { app, page } = await launch()
  await ready(page)
  await probeCall(page, 'focus', 'claude-1')
  await openPalette(page)
  await expect(options(page).filter({ hasText: 'New shell' })).toContainText('Ctrl+Shift+T')
  await expect(options(page).filter({ hasText: 'Find text in the terminal' })).toContainText('Ctrl+Shift+F')
  await app.close()
})

test('given the palette is open, when the Developer picks Dark, then Blueprint turns Dark', async () => {
  const { app, page, shell } = await launch()
  await ready(page)
  await probeCall(page, 'focus', 'claude-1')
  await openPalette(page)
  await page.keyboard.type('dark')
  await expect(options(page)).toHaveText(['Theme: Dark'])
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  await expect.poll(() => shell.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  await app.close()
})

test('given the palette is open, when the Developer presses Escape, then it closes and their keys reach the terminal again', async () => {
  const { app, page, log } = await launch()
  await ready(page)
  await probeCall(page, 'focus', 'shell-1')
  // Typed at once, before the palette's field has the keyboard: none of it may reach the shell.
  await page.keyboard.press(paletteKey)
  await page.keyboard.type('zz')
  await expect(palette(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(palette(page)).toBeHidden()
  await page.keyboard.type('q')
  await expect.poll(() => readLog(log, 'fake-shell.input')).toBe('q')
  await app.close()
})

test('given the palette is open, when the Developer types words no action holds, then it says no action matches', async () => {
  const { app, page } = await launch()
  await ready(page)
  await probeCall(page, 'focus', 'claude-1')
  await openPalette(page)
  await page.keyboard.type('fly to the moon')
  await expect(palette(page)).toContainText('No action matches.')
  await expect(options(page)).toHaveCount(0)
  // Opened again, it starts afresh.
  await page.keyboard.press('Escape')
  await expect(palette(page)).toBeHidden()
  await probeCall(page, 'focus', 'claude-1')
  await openPalette(page)
  await expect(palette(page).getByRole('combobox', { name: 'Action' })).toHaveValue('')
  await app.close()
})

test('given the start screen shows, when the Developer opens the palette, then it lists only actions that need no Folder', async () => {
  const { app, shell } = await launch({ folder: null })
  await expect(shell.getByRole('button', { name: 'Open Folder' })).toBeVisible()
  await openPalette(shell)
  await expect(options(shell).filter({ hasText: 'Add a Folder' })).toHaveCount(1)
  await expect(options(shell).filter({ hasText: 'Open Settings' })).toHaveCount(1)
  await expect(options(shell).filter({ hasText: 'New shell' })).toHaveCount(0)
  await expect(options(shell).filter({ hasText: 'Zoom' })).toHaveCount(0)
  await app.close()
})

test('the palette opens in a pop-out, and a new shell opens in its pane', async () => {
  const { app, page } = await launch()
  await ready(page)
  const pop = await popOut(app, page, 'Shell')
  await probeCall(page, 'focus', 'shell-1')
  await openPalette(pop)
  await expect(palette(pop)).toBeVisible()
  await expect(palette(page)).toHaveCount(0)
  await pop.keyboard.type('new shell')
  await pop.keyboard.press('Enter')
  await expect(groupWith(pop, 'Shell').locator('.dv-tab.dv-active-tab')).toHaveText('Shell 2')
  await app.close()
})

test('the palette key in the sidebar opens the palette over the shown Folder', async () => {
  const { app, page, shell } = await launch()
  await ready(page)
  await shell.keyboard.press(paletteKey)
  await expect(palette(page)).toBeVisible()
  await expect(options(page).filter({ hasText: 'New shell' })).toHaveCount(1)
  await app.close()
})
