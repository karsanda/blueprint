import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { dropTab, gitFolder, launch, probeText, readLog, typeInto } from './launch'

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

async function pickedNotes(): Promise<Awaited<ReturnType<typeof launch>>> {
  const launched = await launch({ folder: gitFolder() })
  const { page } = launched
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'pe')
  await row(page, 'notes.txt').click()
  await expect(added(page)).toContainText('notes: changed by Claude')
  return launched
}

const separator = (win: Page) => win.locator('[data-tab="changes"] [role="separator"]')

async function dragLine(win: Page, dx: number, dy: number): Promise<void> {
  const b = await separator(win).boundingBox()
  if (!b) throw new Error('no line between the list and the difference')
  await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await win.mouse.down()
  await win.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 10 })
  await win.mouse.up()
}

async function expectAbove(page: Page): Promise<void> {
  await expect(pane(page)).toHaveAttribute('data-arrangement', 'above')
  const [list, diff] = [await box(page, 'list'), await box(page, 'difference')]
  expect(list.y + list.height).toBeLessThanOrEqual(diff.y + 1)
}

test('given a listed file, when the Developer picks it, then its difference shows and the list stays in view', async () => {
  const { app, page } = await pickedNotes()
  await expect(row(page, 'notes.txt')).toBeVisible()
  await expect(changesGroup(page).locator('.dv-tab.dv-active-tab')).toHaveText('Changes')
  await expectAbove(page)
  await app.close()
})

test('given a wide pane, when the Developer narrows it, then the list moves above the difference', async () => {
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

test('given the list and the difference, when the Developer drags the line between them, then both resize', async () => {
  const { app, page } = await pickedNotes()
  const [list, diff] = [await box(page, 'list'), await box(page, 'difference')]
  await dragLine(page, 0, 80)
  await expect.poll(async () => (await box(page, 'list')).height - list.height).toBeGreaterThan(74)
  expect(Math.abs((await box(page, 'list')).height - list.height - 80)).toBeLessThanOrEqual(6)
  expect(Math.abs(diff.height - (await box(page, 'difference')).height - 80)).toBeLessThanOrEqual(6)
  await app.close()
})

test('given the Developer resized them while narrow, when the pane widens and narrows again, then the narrow sizes return', async () => {
  const { app, page } = await pickedNotes()
  const before = (await box(page, 'list')).height
  await dragLine(page, 0, 80)
  await expect.poll(async () => (await box(page, 'list')).height).toBeGreaterThan(before + 74)
  const recorded = (await box(page, 'list')).height

  await changesGroup(page).getByRole('button', { name: 'Zoom pane' }).click()
  await expect(pane(page)).toHaveAttribute('data-arrangement', 'beside')
  const [list, diff] = [await box(page, 'list'), await box(page, 'difference')]
  expect(Math.abs((list.width / (list.width + diff.width)) * 100 - 30)).toBeLessThanOrEqual(2)

  await changesGroup(page).getByRole('button', { name: 'Zoom out' }).click()
  await expect(pane(page)).toHaveAttribute('data-arrangement', 'above')
  await expect.poll(async () => Math.abs((await box(page, 'list')).height - recorded)).toBeLessThanOrEqual(4)
  await app.close()
})

test('given resized list and difference, when the Developer reopens the Folder, then both keep their sizes', async () => {
  const first = await pickedNotes()
  const before = (await box(first.page, 'list')).height
  await dragLine(first.page, 0, 80)
  await expect.poll(async () => (await box(first.page, 'list')).height).toBeGreaterThan(before + 74)
  const recorded = (await box(first.page, 'list')).height
  await first.page.waitForTimeout(1000)
  await first.app.close()

  const second = await launch({ folder: first.folder, home: first.home })
  try {
    await expect.poll(() => probeText(second.page, 'claude-1')).toContain('claude ready')
    await expect
      .poll(async () => Math.abs((await box(second.page, 'list')).height - recorded))
      .toBeLessThanOrEqual(6)
  } finally {
    await second.app.close()
  }
})

test('the arrow keys on the line resize the list', async () => {
  const { app, page } = await pickedNotes()
  const before = (await box(page, 'list')).height
  await separator(page).focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  await expect.poll(async () => (await box(page, 'list')).height).toBeGreaterThanOrEqual(before + 10)
  await app.close()
})

test('a Changes pane in a column keeps its arrangement and its difference behind a zoom', async () => {
  const { app, page } = await pickedNotes()
  const groupOf = (title: string) =>
    page.locator('.dv-groupview', {
      has: page.locator('.dv-tab', { hasText: new RegExp(`^\\s*${title}\\s*$`) }),
    })
  const middle = async (title: string, down = 0.5) => {
    const b = (await groupOf(title).locator('.dv-content-container').boundingBox())!
    return [b.x + b.width / 2, b.y + b.height * down] as const
  }
  // Shell into the Changes pane, then Changes under Claude: Changes shares the left column with Claude.
  await dropTab(page, 'Shell', ...(await middle('Changes')))
  await expect(page.locator('.dv-groupview')).toHaveCount(2)
  await dropTab(page, 'Changes', ...(await middle('Claude', 0.95)))
  await expect(page.locator('.dv-groupview')).toHaveCount(3)
  await expect(pane(page)).toHaveAttribute('data-arrangement', 'above')
  // dockview hides a pane behind a zoom by giving it no height. Record any flip, and mark the difference part,
  // which a flip would rebuild.
  await page.evaluate(() => {
    const root = document.querySelector('[data-tab="changes"]')!
    new MutationObserver(() => {
      document.body.dataset['flips'] =
        `${document.body.dataset['flips'] ?? ''} ${root.getAttribute('data-arrangement')}`
    }).observe(root, { attributes: true, attributeFilter: ['data-arrangement'] })
    root.querySelector('[data-part="difference"]')?.setAttribute('data-mark', 'kept')
  })
  await groupOf('Claude').getByRole('button', { name: 'Zoom pane' }).click()
  await page.waitForTimeout(300)
  await groupOf('Claude').getByRole('button', { name: 'Zoom out' }).click()
  await page.waitForTimeout(300)
  await expect(page.locator('body')).not.toHaveAttribute('data-flips')
  await expect(diffPart(page)).toHaveAttribute('data-mark', 'kept')
  await app.close()
})

const scrollTop = (part: ReturnType<typeof listPart>) => part.evaluate((el) => el.scrollTop)

const topRow = (part: ReturnType<typeof listPart>) =>
  part.evaluate((el) => {
    const top = el.getBoundingClientRect().top
    const rows = [...el.querySelectorAll<HTMLElement>('[data-path]')]
    return rows.find((r) => r.getBoundingClientRect().bottom > top + 1)?.dataset['path'] ?? null
  })

test('a rebuilt Changes pane shows the same difference at once, at the same scroll positions', async () => {
  const folder = gitFolder()
  const { app, page, log } = await launch({ folder })
  // Fits macOS CI's 1024 × 768 screen, is wide enough when zoomed to put the list beside the difference, and
  // narrow enough that list rows wrap, so the rebuilt list must keep its rows in view, not just its offset.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1024, 640))
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'p')
  await expect.poll(() => readLog(log, 'claude.hooks')).toContain('UserPromptSubmit 204')
  // Enough Changes to scroll the list, and a long highlighted file to scroll the difference.
  for (let i = 0; i < 60; i++)
    writeFileSync(join(folder, `file-${String(i).padStart(2, '0')}.txt`), `line ${i}\n`)
  writeFileSync(
    join(folder, 'long.ts'),
    Array.from({ length: 300 }, (_, i) => `export const value${i} = ${i}\n`).join(''),
  )
  await row(page, 'long.ts').click()
  await expect(diffPart(page).locator('.bp-diff-text span[style]').first()).toBeAttached()
  await listPart(page).evaluate((el) => {
    el.scrollTop = 300
  })
  await diffPart(page).evaluate((el) => {
    el.scrollTop = 2000
  })
  const listTop = await topRow(listPart(page))
  // Record any moment the rebuilt difference shows the empty note or plain rows, and mark the old part.
  await page.evaluate(() => {
    const root = document.querySelector('[data-tab="changes"]')!
    new MutationObserver(() => {
      const diff = root.querySelector('[data-part="difference"]')
      if (!diff) return
      if (diff.querySelector('.bp-changes-note')) document.body.dataset['flash'] = 'empty'
      else if (diff.querySelector('.bp-diff-row') && !diff.querySelector('.bp-diff-text span[style]'))
        document.body.dataset['flash'] = 'plain'
    }).observe(root, { childList: true, subtree: true })
    root.querySelector('[data-part="difference"]')?.setAttribute('data-mark', 'old')
  })

  for (const button of ['Zoom pane', 'Zoom out']) {
    await changesGroup(page).getByRole('button', { name: button }).click()
    await expect(diffPart(page)).not.toHaveAttribute('data-mark', 'old')
    await expect(page.locator('body')).not.toHaveAttribute('data-flash')
    await expect.poll(() => scrollTop(diffPart(page))).toBe(2000)
    // The same rows, rather than the same offset: in a narrow list rows wrap, and the list keeps them in view.
    await expect.poll(() => topRow(listPart(page))).toBe(listTop)
    await diffPart(page).evaluate((el) => el.setAttribute('data-mark', 'old'))
  }
  await app.close()
})

test('the line between the list and the difference has a name, and shows when it has the keyboard', async () => {
  const { app, page } = await pickedNotes()
  const line = page.getByRole('separator', { name: 'Resize the list' })
  await expect(line).toBeVisible()
  const band = () => line.evaluate((el) => getComputedStyle(el, '::after').backgroundColor)
  expect(await band()).toBe('rgba(0, 0, 0, 0)')
  // The last row's file menu comes just before it on the way through the pane.
  await page.locator('[data-tab="changes"]').getByRole('button', { name: 'File menu' }).last().focus()
  await page.keyboard.press('Tab')
  await expect(line).toBeFocused()
  await expect.poll(band).not.toBe('rgba(0, 0, 0, 0)')
  await app.close()
})

test("the divider's panels carry ids of their own", async () => {
  const { app, page } = await pickedNotes()
  await expect(page.locator('#changes-list')).toHaveCount(1)
  await expect(page.locator('#changes-difference')).toHaveCount(1)
  await expect(page.locator('#list, #difference')).toHaveCount(0)
  await app.close()
})

test('given a line wider than the pane, when the Developer picks its file, then it wraps and nothing scrolls sideways', async () => {
  const folder = gitFolder()
  const { app, page, log } = await launch({ folder })
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'p')
  await expect.poll(() => readLog(log, 'claude.hooks')).toContain('UserPromptSubmit 204')
  // Words and one unbroken run, so both kinds of long line must wrap.
  const long = `${'wide words '.repeat(40)}${'x'.repeat(400)}`
  writeFileSync(join(folder, 'long.txt'), `short\n${long}\n`)
  await row(page, 'long.txt').click()
  await expect(added(page)).toHaveCount(2)
  const [short, wide] = [added(page).nth(0), added(page).nth(1)]
  const shortBox = await short.boundingBox()
  const wideBox = await wide.boundingBox()
  expect(wideBox!.height).toBeGreaterThan(shortBox!.height * 3)
  // The wrapped text starts where every row's text starts: the gutter stays beside it.
  const textLeft = (r: typeof short) =>
    r.locator('.bp-diff-text').evaluate((el) => el.getBoundingClientRect().left)
  expect(await textLeft(wide)).toBe(await textLeft(short))
  expect(await diffPart(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await app.close()
})
