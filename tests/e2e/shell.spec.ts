import { expect, test } from '@playwright/test'
import { launch, probeText, readLog } from './launch'

function lines(text: string): string[] {
  return text.trim().split('\n').filter(Boolean)
}

test('the Folder fills the space below the top bar', async () => {
  const { app, page, shell } = await launch()
  // The area reaches main after the shell page's first layout, so the Folder's view may take a moment to fit.
  await expect
    .poll(async () => {
      const area = await shell.locator('[data-folder-area]').evaluate((el) => {
        const { width, height } = el.getBoundingClientRect()
        return { width, height }
      })
      const inner = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
      return Math.abs(area.width - inner.width) <= 1 && Math.abs(area.height - inner.height) <= 1
    })
    .toBe(true)
  await app.close()
})

test("the top bar's page cannot start a terminal", async () => {
  const { app, page, shell, log } = await launch()
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
  const answer = await shell
    .evaluate(() => window.blueprint.startTerminal({ tabId: 'shell-9', kind: 'shell', cols: 80, rows: 24 }))
    .catch(() => 'refused' as const)
  if (answer !== 'refused') expect(answer.ok).toBe(false)
  await page.waitForTimeout(500)
  expect(lines(readLog(log, 'fake-shell.start'))).toHaveLength(1)
  await app.close()
})

test('a Folder page cannot open a Folder', async () => {
  const { app, page } = await launch()
  await app.evaluate(({ dialog }) => {
    globalThis.openDialogCalls = 0
    dialog.showOpenDialog = () => {
      globalThis.openDialogCalls = (globalThis.openDialogCalls ?? 0) + 1
      return Promise.resolve({ canceled: true, filePaths: [] })
    }
  })
  await page.evaluate(() => window.blueprint.addFolder()).catch(() => undefined)
  await page.waitForTimeout(500)
  expect(await app.evaluate(() => globalThis.openDialogCalls)).toBe(0)
  await app.close()
})
