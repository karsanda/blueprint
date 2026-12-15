import { expect, type Page, test } from '@playwright/test'
import { folderKey } from '../../src/main/layout/store'
import {
  addFolder,
  keepKeyTrails,
  launch,
  type Launched,
  newFolder,
  popOut,
  probeBackground,
  probePalette,
  readLog,
  ready,
  shownFolders,
  typeInto,
} from './launch'

keepKeyTrails()

const SHEET = {
  blueprint: '#162d4b',
  light: '#eceeed',
  dark: '#0d131b',
}

const themeOf = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.documentElement.dataset.theme)

const terminalBackground = (page: Page, tabId: string): Promise<string | null> => probeBackground(page, tabId)

async function pick(run: Launched, label: string): Promise<void> {
  const button = run.shell.getByRole('button', { name: 'Settings' })
  // The button says whether Settings show once the page has drawn them; a second click would close them.
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  const settings = run.shell.getByRole('region', { name: 'Settings' })
  await expect(settings).toBeVisible()
  await settings.getByRole('radio', { name: label }).click()
  await expect(settings.getByRole('radio', { name: label })).toBeChecked()
}

test('given a Folder shows, when the Developer opens Settings and picks Light, then the panes and the terminals turn Light', async () => {
  const run = await launch()
  await ready(run.page)
  expect(await themeOf(run.page)).toBe('blueprint')
  await run.shell.getByRole('button', { name: 'Settings' }).click()
  await expect(run.shell.getByRole('region', { name: 'Settings' })).toBeVisible()
  await expect.poll(() => shownFolders(run.app)).toEqual([])
  await pick(run, 'Light')
  await expect.poll(() => themeOf(run.shell)).toBe('light')
  await expect.poll(() => themeOf(run.page)).toBe('light')
  await expect.poll(() => terminalBackground(run.page, 'claude-1')).toBe(SHEET.light)
  await expect.poll(() => terminalBackground(run.page, 'shell-1')).toBe(SHEET.light)
  await run.app.close()
})

/** Relative luminance of a #rrggbb colour, as WCAG counts it. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.039_28 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('given any theme, when the Developer reads a long reply, then its text stands out from the page without glaring', async () => {
  const run = await launch()
  await ready(run.page)
  for (const [label, theme] of [
    ['Blueprint', 'blueprint'],
    ['Light', 'light'],
    ['Dark', 'dark'],
  ] as const) {
    await pick(run, label)
    await expect.poll(() => terminalBackground(run.page, 'claude-1')).toBe(SHEET[theme])
    const palette = await probePalette(run.page, 'claude-1')
    if (!palette) throw new Error('claude-1 has no palette')
    const { background, foreground } = palette
    // Black is the background's own shade; the cursor and selection are no text.
    const text = Object.entries(palette).filter(
      ([name, colour]) => colour.startsWith('#') && !/^(background|black|cursor)/.test(name),
    )
    const glaring = text
      .filter(([, colour]) => contrast(colour, background) > 10.5)
      .map(([name]) => `${theme} ${name}`)
    expect(glaring).toEqual([])
    expect(contrast(foreground, background)).toBeGreaterThanOrEqual(9)
    const panes = await run.page.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      return {
        ink: style.getPropertyValue('--bp-ink').trim(),
        sheet: style.getPropertyValue('--bp-sheet').trim(),
      }
    })
    expect(contrast(panes.ink, panes.sheet)).toBeGreaterThanOrEqual(9)
    expect(contrast(panes.ink, panes.sheet)).toBeLessThanOrEqual(10.5)
  }
  await run.app.close()
})

test('given a pane is popped out, when the Developer picks Dark, then the popped-out pane turns Dark too', async () => {
  const run = await launch()
  await ready(run.page)
  const pop = await popOut(run.app, run.page, 'Shell')
  await pick(run, 'Dark')
  await expect.poll(() => themeOf(pop)).toBe('dark')
  // The Folder's page draws into its pop-out, so the pop-out's terminal is the Folder page's.
  await expect.poll(() => terminalBackground(run.page, 'shell-1')).toBe(SHEET.dark)
  await expect.poll(() => terminalBackground(run.page, 'claude-1')).toBe(SHEET.dark)
  await run.app.close()
})

test('given the Developer picked Light, when they start Blueprint again, then it opens in Light', async () => {
  const first = await launch()
  await ready(first.page)
  await pick(first, 'Light')
  await expect.poll(() => themeOf(first.page)).toBe('light')
  await first.app.close()
  const second = await launch({ folder: first.folder, home: first.home })
  try {
    await expect.poll(() => themeOf(second.shell)).toBe('light')
    await expect.poll(() => themeOf(second.page)).toBe('light')
    await expect.poll(() => terminalBackground(second.page, 'claude-1')).toBe(SHEET.light)
    await second.shell.getByRole('button', { name: 'Settings' }).click()
    await expect(second.shell.getByRole('radio', { name: 'Light' })).toBeChecked()
  } finally {
    await second.app.close()
  }
})

test('given Match the desktop is picked, when the desktop turns dark, then Blueprint turns Dark', async () => {
  const run = await launch()
  await ready(run.page)
  // The desktop is light, until the test turns it dark.
  await run.app.evaluate(({ nativeTheme }) => {
    let dark = false
    Object.defineProperty(nativeTheme, 'shouldUseDarkColors', { configurable: true, get: () => dark })
    globalThis.turnDesktop = (next: boolean) => {
      dark = next
      nativeTheme.emit('updated')
    }
  })
  await pick(run, 'Match the desktop')
  await expect.poll(() => themeOf(run.page)).toBe('light')
  await run.app.evaluate(() => globalThis.turnDesktop?.(true))
  await expect.poll(() => themeOf(run.page)).toBe('dark')
  await expect.poll(() => themeOf(run.shell)).toBe('dark')
  await expect.poll(() => terminalBackground(run.page, 'claude-1')).toBe(SHEET.dark)
  await run.app.close()
})

test('given Settings show, when the Developer closes them, then the Folder shows again with its programs running', async () => {
  const run = await launch()
  await ready(run.page)
  await typeInto(run.page, 'shell-1', 'a')
  await run.shell.getByRole('button', { name: 'Settings' }).click()
  await expect.poll(() => shownFolders(run.app)).toEqual([])
  await expect(run.shell.getByRole('region', { name: 'Settings' })).toBeVisible()
  await run.shell.keyboard.press('Escape')
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await run.shell.getByRole('button', { name: 'Settings' }).click()
  await run.shell.getByRole('button', { name: 'Done' }).click()
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await typeInto(run.page, 'shell-1', 'b')
  await expect.poll(() => readLog(run.log, 'fake-shell.input')).toBe('ab')
  await run.app.close()
})

test('Settings show on the start screen too, and the start screen comes back after', async () => {
  const run = await launch({ folder: null })
  await run.shell.getByRole('button', { name: 'Settings' }).click()
  await expect(run.shell.getByRole('region', { name: 'Settings' })).toBeVisible()
  await expect(run.shell.getByRole('button', { name: 'Open Folder' })).toHaveCount(0)
  await run.shell.getByRole('button', { name: 'Settings' }).click()
  await expect(run.shell.getByRole('button', { name: 'Open Folder' })).toBeVisible()
  await run.app.close()
})

test('a Folder added while Settings show closes them and shows that Folder', async () => {
  const run = await launch()
  await ready(run.page)
  await run.shell.getByRole('button', { name: 'Settings' }).click()
  await expect(run.shell.getByRole('region', { name: 'Settings' })).toBeVisible()
  const b = newFolder()
  await addFolder(run, b)
  await expect(run.shell.getByRole('region', { name: 'Settings' })).toHaveCount(0)
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(b)])
  await run.app.close()
})

test('a page has its theme before it first draws', async () => {
  const first = await launch()
  await ready(first.page)
  await pick(first, 'Dark')
  await first.app.close()
  const second = await launch({ folder: first.folder, home: first.home })
  try {
    // The preload read it, so the page did not start in Blueprint's colours.
    for (const page of [second.shell, second.page])
      expect(await page.evaluate(() => window.blueprint.appearance)).toEqual({
        choice: 'dark',
        theme: 'dark',
      })
  } finally {
    await second.app.close()
  }
})
