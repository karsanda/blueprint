import { expect, type Page, test } from '@playwright/test'
import { launch, probeScroll, probeSelection, probeSize, probeText, readLog, typeInto } from './launch'

const findKey = 'Control+Shift+F'

function bar(page: Page, tabId: string) {
  return page.locator(`[data-tab="${tabId}"] [role="search"]`)
}

/** The line of the terminal the active match sits on, and whether it shows. */
async function activeMatch(page: Page, tabId: string): Promise<{ line: string; shown: boolean }> {
  const selection = await probeSelection(page, tabId)
  const scroll = await probeScroll(page, tabId)
  const size = await probeSize(page, tabId)
  if (!selection || !scroll || !size) return { line: '', shown: false }
  const line = (await probeText(page, tabId)).split('\n')[selection.row] ?? ''
  return { line, shown: selection.row >= scroll.top && selection.row < scroll.top + size.rows }
}

async function longShell(page: Page): Promise<void> {
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
  await typeInto(page, 'shell-1', 'L')
  await expect.poll(() => probeText(page, 'shell-1')).toContain('line 500')
}

test('given a shell with a long output, when the Developer finds text from far back, then the terminal scrolls to the newest match and the bar counts the matches', async () => {
  const { app, page } = await launch()
  await longShell(page)
  await page.keyboard.press(findKey)
  await expect(bar(page, 'shell-1')).toBeVisible()
  // "line 25" is in line 25 and lines 250 to 259: eleven matches, the newest in line 259.
  await page.keyboard.type('line 25')
  await expect(bar(page, 'shell-1')).toContainText('11 of 11')
  await expect.poll(() => activeMatch(page, 'shell-1')).toEqual({ line: 'line 259', shown: true })
  await app.close()
})

test('given the find bar shows matches, when the Developer presses Enter and then Shift+Enter, then it goes to the match before and back', async () => {
  const { app, page } = await launch()
  await longShell(page)
  await page.keyboard.press(findKey)
  await page.keyboard.type('line 25')
  await expect(bar(page, 'shell-1')).toContainText('11 of 11')
  await page.keyboard.press('Enter')
  await expect(bar(page, 'shell-1')).toContainText('10 of 11')
  await expect.poll(() => activeMatch(page, 'shell-1')).toEqual({ line: 'line 258', shown: true })
  await page.keyboard.press('Shift+Enter')
  await expect(bar(page, 'shell-1')).toContainText('11 of 11')
  await expect.poll(() => activeMatch(page, 'shell-1')).toEqual({ line: 'line 259', shown: true })
  await app.close()
})

test('given the find bar is open, when the Developer presses Escape, then the bar closes and their keys reach the terminal again', async () => {
  const { app, page, log } = await launch()
  await longShell(page)
  await page.keyboard.press(findKey)
  await page.keyboard.type('line 25')
  await expect(bar(page, 'shell-1')).toContainText('11 of 11')
  const found = await probeScroll(page, 'shell-1')
  await page.keyboard.press('Escape')
  await expect(bar(page, 'shell-1')).toBeHidden()
  // The terminal stays where the text was found.
  expect((await probeScroll(page, 'shell-1'))?.top).toBe(found?.top)
  await page.keyboard.type('q')
  await expect.poll(() => readLog(log, 'fake-shell.input')).toBe('Lq')
  await app.close()
})

test('given a Claude session, when the Developer presses Ctrl+Shift+F, then the find bar opens over it and Claude Code receives no key', async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'L')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('line 500')
  await page.keyboard.press(findKey)
  await expect(bar(page, 'claude-1')).toBeVisible()
  await page.keyboard.type('line 499')
  await expect(bar(page, 'claude-1')).toContainText('1 of 1')
  // A second press keeps the bar, with the keyboard in it.
  await page.keyboard.press(findKey)
  await page.keyboard.type('line 3')
  await expect(bar(page, 'claude-1')).toContainText('of 111')
  await page.keyboard.press('Escape')
  await page.keyboard.type('q')
  // Only what was typed in the terminal: no Ctrl+F, and nothing typed in the bar.
  await expect.poll(() => readLog(log, 'claude.input')).toBe('Lq')
  await app.close()
})

test('given the find bar is open, when the Developer types text the terminal does not hold, then the bar says no matches', async () => {
  const { app, page } = await launch()
  await longShell(page)
  const before = await probeScroll(page, 'shell-1')
  await page.keyboard.press(findKey)
  await page.keyboard.type('line 501')
  await expect(bar(page, 'shell-1')).toContainText('No matches')
  expect((await probeScroll(page, 'shell-1'))?.top).toBe(before?.top)
  await app.close()
})
