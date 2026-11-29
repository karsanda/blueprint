import { expect, type Page, test } from '@playwright/test'
import { gitFolder, launch, probeText, typeInto } from './launch'

const pane = (page: Page) => page.locator('[data-tab="changes"]')
const listPart = (page: Page) => pane(page).locator('[data-part="list"]')
const diffPart = (page: Page) => pane(page).locator('[data-part="difference"]')
const row = (page: Page, path: string) => listPart(page).locator(`[data-path="${path}"]`)
const changesGroup = (page: Page) =>
  page.locator('.dv-groupview', { has: page.locator('.dv-tab', { hasText: /^\s*Changes\s*$/ }) })
const added = (page: Page) => diffPart(page).locator('.bp-diff-row[data-kind="add"]')

async function box(page: Page, part: 'list' | 'difference') {
  const b = await (part === 'list' ? listPart(page) : diffPart(page)).boundingBox()
  if (!b) throw new Error(`no ${part} part`)
  return b
}

/** Opens a Folder where Claude has edited notes.txt, and picks it. */
async function pickedNotes(): Promise<Awaited<ReturnType<typeof launch>>> {
  const launched = await launch({ folder: gitFolder() })
  const { page } = launched
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'pe')
  await row(page, 'notes.txt').click()
  await expect(added(page)).toContainText('notes: changed by Claude')
  return launched
}

async function expectAbove(page: Page): Promise<void> {
  await expect(pane(page)).toHaveAttribute('data-arrangement', 'above')
  const [list, diff] = [await box(page, 'list'), await box(page, 'difference')]
  expect(list.y + list.height).toBeLessThanOrEqual(diff.y + 1)
}

test('picking a listed file shows its difference while the list stays in view', async () => {
  const { app, page } = await pickedNotes()
  await expect(row(page, 'notes.txt')).toBeVisible()
  await expect(changesGroup(page).locator('.dv-tab.dv-active-tab')).toHaveText('Changes')
  await expectAbove(page)
  await app.close()
})

test('narrowing a wide Changes pane moves the list above the difference', async () => {
  const { app, page } = await pickedNotes()
  await changesGroup(page).getByRole('button', { name: 'Zoom pane' }).click()
  await expect(pane(page)).toHaveAttribute('data-arrangement', 'beside')
  const [list, diff] = [await box(page, 'list'), await box(page, 'difference')]
  expect(list.x + list.width).toBeLessThanOrEqual(diff.x + 1)
  expect(Math.abs(list.y - diff.y)).toBeLessThanOrEqual(2)
  await expect(added(page)).toContainText('notes: changed by Claude')

  await changesGroup(page).getByRole('button', { name: 'Zoom out' }).click()
  await expectAbove(page)
  await expect(added(page)).toContainText('notes: changed by Claude')
  await app.close()
})
