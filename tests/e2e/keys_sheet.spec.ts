import { expect, test } from '@playwright/test'
import { keepKeyTrails, launch, type Launched, ready } from './launch'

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

async function openAt(run: Launched, width: number, height: number): Promise<void> {
  await run.app.evaluate(
    ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(size.width, size.height),
    {
      width,
      height,
    },
  )
  await expect.poll(() => run.shell.evaluate(() => window.innerWidth)).toBeLessThan(width + 20)
  await expect.poll(() => run.shell.evaluate(() => window.innerWidth)).toBeGreaterThan(width - 40)
  await run.shell.getByRole('button', { name: 'Settings' }).click()
  await expect(run.shell.getByRole('region', { name: 'Settings' })).toBeVisible()
}

test('given the window is narrow, when the Developer opens Settings, then they fit its width and nothing scrolls sideways', async () => {
  const run = await launch()
  await ready(run.page)
  await openAt(run, 560, 700)
  const settings = run.shell.getByRole('region', { name: 'Settings' })
  const fits = await settings.evaluate((el) => {
    const area = el.parentElement!
    return { scrolls: area.scrollWidth > area.clientWidth, width: el.getBoundingClientRect().width }
  })
  expect(fits.scrolls).toBe(false)
  expect(fits.width).toBeLessThan(460)
  await run.app.close()
})

test('given a wide window, when the Developer opens Settings, then Keys sit beside the colour themes', async () => {
  const run = await launch()
  await ready(run.page)
  await openAt(run, 1600, 900)
  const themes = (await run.shell.getByRole('radiogroup', { name: 'Colour theme' }).boundingBox())!
  const keys = (await run.shell.getByRole('table', { name: 'Keys' }).boundingBox())!
  expect(keys.x).toBeGreaterThanOrEqual(themes.x + themes.width)
  expect(keys.y).toBeLessThan(themes.y + themes.height)
  await run.app.close()
})
