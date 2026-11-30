import { expect, test } from '@playwright/test'
import { launch } from './launch'

/** True when a FontFace of this family has finished loading (document.fonts.check alone passes for unknown families). */
function fontLoaded(family: string): boolean {
  return [...document.fonts].some((f) => f.family.replaceAll('"', '') === family && f.status === 'loaded')
}

test('opens a Blueprint window in the Blueprint look', async () => {
  const { app, page, shell } = await launch()
  expect(await page.title()).toBe('Blueprint')
  await expect(shell.getByRole('banner')).toContainText('BLUEPRINT')
  expect(await page.evaluate(fontLoaded, 'Overpass Variable')).toBe(true)
  expect(await page.evaluate(fontLoaded, 'Cascadia Code Variable')).toBe(true)
  await app.close()
})

test('the top bar names the Folder and offers no layouts', async () => {
  const { app, page, shell, folder } = await launch()
  const bar = shell.getByRole('banner')
  await expect(bar).toContainText(folder)
  // The Developer arranges the panes by hand; Blueprint keeps no preset layouts.
  await expect(page.locator('[data-tab="claude-1"]')).toBeVisible()
  // Its one button opens Settings (#31).
  await expect(bar.getByRole('button')).toHaveCount(1)
  await expect(bar.getByRole('button', { name: 'Settings' })).toBeVisible()
  await app.close()
})
