import { basename } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, probeCall, probeText, readLog, shownNotifications, stubDesktop, typeInto } from './launch'

function groupWith(page: Page, title: string): Locator {
  return page.locator('.dv-groupview', { has: page.locator('.dv-tab', { hasText: title }) })
}

test('given the window is not in front, when a session needs the Developer, then a desktop notification appears', async () => {
  const { app, page, folder, log } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await stubDesktop(app, { focused: false })
  await typeInto(page, 'claude-1', 'p?')
  await expect
    .poll(() => shownNotifications(app))
    .toEqual([
      {
        title: 'Needs you: Claude',
        body: `Claude Code is waiting for your answer in ${basename(folder)}.`,
      },
    ])
  // The backup Notification arrives from Claude Code, not from a key the Developer pressed.
  await page.evaluate("window.blueprint.write('claude-1', 'n')")
  await expect.poll(() => readLog(log, 'claude.hooks')).toContain('Notification 204')
  await page.waitForTimeout(300)
  expect(await shownNotifications(app)).toHaveLength(1)
  await app.close()
})

test('no notification while the window is in front', async () => {
  const { app, page } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await stubDesktop(app, { focused: true })
  await typeInto(page, 'claude-1', 'p?')
  await expect(page.locator('[data-tab="claude-1"]')).toHaveAttribute('data-status', 'needs-you')
  await page.waitForTimeout(300)
  expect(await shownNotifications(app)).toEqual([])
  await app.close()
})

test('the marks still show when the Operating system cannot notify', async () => {
  const { app, page } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await stubDesktop(app, { focused: false, supported: false })
  await typeInto(page, 'claude-1', 'p?')
  await expect(page.locator('[data-tab="claude-1"]')).toHaveAttribute('data-status', 'needs-you')
  await expect(groupWith(page, 'Claude').getByLabel('Needs you')).toBeVisible()
  await expect.poll(() => page.title()).toBe('Needs you: Claude — Blueprint')
  await page.waitForTimeout(300)
  expect(await shownNotifications(app)).toEqual([])
  await app.close()
})

test('given a notification, when the Developer clicks it, then the window comes forward with that session focused', async () => {
  const { app, page } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await stubDesktop(app, { focused: false })
  await typeInto(page, 'claude-1', 'p?')
  await expect.poll(async () => (await shownNotifications(app)).length).toBe(1)

  await probeCall(page, 'focus', 'shell-1')
  await groupWith(page, 'Shell').getByRole('button', { name: 'Zoom pane' }).click()
  await expect(page.locator('[data-tab="claude-1"]')).toBeHidden()

  await app.evaluate(() => globalThis.shown?.[0]?.emit('click'))
  await expect.poll(() => app.evaluate(() => globalThis.windowCalls)).toContain('focus')
  await expect(page.locator('[data-tab="claude-1"]')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('[data-tab]')?.getAttribute('data-tab')))
    .toBe('claude-1')
  await app.close()
})
