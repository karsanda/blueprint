import { expect, type Locator, type Page, test } from '@playwright/test'
import { dropTab, launch, probeText } from './launch'

/** Exact title: `Claude` is also part of `Claude 2`. */
function tab(page: Page, title: string): Locator {
  return page.locator('.dv-tab', { hasText: new RegExp(`^\\s*${title}\\s*$`) })
}

function groupWith(page: Page, title: string): Locator {
  return page.locator('.dv-groupview', { has: tab(page, title) })
}

const floating = (page: Page) => page.locator('.dv-resize-container')

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await locator.boundingBox()
  if (!b) throw new Error('not visible')
  return b
}

async function paneMenu(page: Page, title: string, item: string): Promise<void> {
  await groupWith(page, title).getByRole('button', { name: 'Pane menu' }).click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}

async function ready(page: Page): Promise<void> {
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
}

test('given a floated pane, when the Developer docks it, then it returns beside the pane it left', async () => {
  const { app, page } = await launch()
  await ready(page)
  await paneMenu(page, 'Changes', 'Float')
  await expect(floating(page)).toHaveCount(1)
  await expect(floating(page).locator('.dv-tab', { hasText: 'Changes' })).toBeVisible()
  await expect(page.locator('.dv-groupview')).toHaveCount(3)

  await paneMenu(page, 'Changes', 'Dock')
  await expect(floating(page)).toHaveCount(0)
  await expect(page.locator('.dv-groupview')).toHaveCount(3)
  // Claude and Shell tie for the pane left of Changes; Changes docks to the right of whichever one it left.
  const [claude, shell, changes, dock] = await Promise.all([
    box(groupWith(page, 'Claude')),
    box(groupWith(page, 'Shell')),
    box(groupWith(page, 'Changes')),
    box(page.locator('.dv-dockview').first()),
  ])
  const neighbour = [claude, shell].find((b) => Math.abs(b.y - changes.y) <= 1)
  expect(neighbour).toBeDefined()
  expect(changes.x).toBeGreaterThanOrEqual(neighbour!.x + neighbour!.width - 1)
  expect(Math.abs(changes.height - neighbour!.height)).toBeLessThanOrEqual(1)
  expect(changes.height).toBeLessThan(dock.height - 50)
  await app.close()
})

test('given a floating pane whose neighbour closed, when the Developer docks it, then it docks at the right edge', async () => {
  const { app, page } = await launch()
  await ready(page)
  // With Shell in the Claude pane, Claude 2 is the only pane left of Changes.
  const target = await box(groupWith(page, 'Claude').locator('.dv-content-container'))
  await dropTab(page, 'Shell', target.x + target.width / 2, target.y + target.height / 2)
  await expect(page.locator('.dv-groupview')).toHaveCount(2)
  await groupWith(page, 'Claude').getByRole('button', { name: 'New tab' }).click()
  await page.getByRole('menuitem', { name: 'New Claude session' }).click()
  await expect.poll(() => probeText(page, 'claude-2')).toContain('claude ready')
  await paneMenu(page, 'Changes', 'Float')
  await expect(floating(page)).toHaveCount(1)
  await tab(page, 'Claude 2').hover()
  await tab(page, 'Claude 2').locator('.dv-default-tab-action').click()
  await expect(tab(page, 'Claude 2')).toHaveCount(0)

  await paneMenu(page, 'Changes', 'Dock')
  await expect(floating(page)).toHaveCount(0)
  const dock = await box(page.locator('.dv-dockview').first())
  const changes = await box(groupWith(page, 'Changes'))
  expect(Math.abs(changes.x + changes.width - (dock.x + dock.width))).toBeLessThanOrEqual(8)
  expect(Math.abs(changes.height - dock.height)).toBeLessThanOrEqual(8)
  await app.close()
})

test('given a floating pane, when the Developer reopens the Folder, then it floats again', async () => {
  const first = await launch()
  await ready(first.page)
  await paneMenu(first.page, 'Changes', 'Float')
  await expect(floating(first.page)).toHaveCount(1)
  await first.page.waitForTimeout(1000)
  await first.app.close()

  const second = await launch({ folder: first.folder, home: first.home })
  try {
    await expect(floating(second.page)).toHaveCount(1)
    await expect(floating(second.page).locator('.dv-tab', { hasText: 'Changes' })).toBeVisible()
  } finally {
    await second.app.close()
  }
})

test('the pane menu offers Float on a docked pane and Dock on a floating one', async () => {
  const { app, page } = await launch()
  await ready(page)
  await groupWith(page, 'Changes').getByRole('button', { name: 'Pane menu' }).click()
  await expect(page.getByRole('menuitem', { name: 'Float', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Dock', exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Float', exact: true }).click()
  await groupWith(page, 'Changes').getByRole('button', { name: 'Pane menu' }).click()
  await expect(page.getByRole('menuitem', { name: 'Dock', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Float', exact: true })).toHaveCount(0)
  await app.close()
})
