import { expect, test } from '@playwright/test'
import { keepKeyTrails, launch, ready } from './launch'

keepKeyTrails()

test('given a Folder shows, when the Developer opens Settings, then Keys lists Ctrl+Shift+N as a new Claude session', async () => {
  const run = await launch()
  await ready(run.page)
  await run.shell.getByRole('button', { name: 'Settings' }).click()
  const keys = run.shell.getByRole('table', { name: 'Keys' })
  await expect(keys).toBeVisible()
  const row = keys.getByRole('row').filter({ hasText: 'Ctrl+Shift+N' })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('New Claude session')
  await run.app.close()
})

test('given the window is short, when the Developer opens Settings, then they can scroll to the last key', async () => {
  const run = await launch()
  await ready(run.page)
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 420))
  await expect.poll(() => run.shell.evaluate(() => window.innerHeight)).toBeLessThan(440)
  const gear = run.shell.getByRole('button', { name: 'Settings' })
  await gear.click()
  const last = run.shell.getByRole('table', { name: 'Keys' }).getByRole('row').last()
  await expect(last).not.toBeInViewport()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
  await expect(gear).toBeInViewport()
  await run.app.close()
})
