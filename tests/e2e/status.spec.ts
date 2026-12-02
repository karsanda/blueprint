import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launch, probeCall, probeText, readLog, typeInto } from './launch'

test("Claude Code gets Blueprint's hooks in a private settings file, removed on quit", async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')

  const args: string[] = JSON.parse(readLog(log, 'claude.start').trim().split('\n')[0] ?? '{}').args
  const at = args.indexOf('--settings')
  expect(at).toBeGreaterThan(-1)
  const file = args[at + 1] ?? ''
  expect(statSync(file).mode & 0o777).toBe(0o600)

  const settings: { hooks: Record<string, { hooks: { url: string }[] }[]> } = JSON.parse(
    readFileSync(file, 'utf8'),
  )
  expect(Object.keys(settings.hooks).toSorted()).toEqual([
    'Notification',
    'PermissionRequest',
    'PostToolUse',
    'PostToolUseFailure',
    'PreToolUse',
    'SessionEnd',
    'Stop',
    'UserPromptSubmit',
  ])
  for (const matchers of Object.values(settings.hooks)) {
    expect(matchers[0]?.hooks[0]?.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/hook\/[A-Za-z0-9-]+$/)
  }

  await typeInto(page, 'claude-1', 'p')
  await expect.poll(() => readLog(log, 'claude.hooks')).toBe('UserPromptSubmit 204\n')

  await app.close()
  expect(existsSync(file)).toBe(false)
  expect(existsSync(dirname(file))).toBe(false)
})

test('a Claude session starts idle', async () => {
  const { app, page } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await expect(pane).toHaveAttribute('data-status', 'idle')
  await expect(pane).toContainText('Idle')
  await expect(page.locator('[data-tab="shell-1"]')).not.toHaveAttribute('data-status', /.*/)
  await app.close()
})

test('given a session that needs the Developer, when the Developer answers, then it shows as working', async () => {
  const { app, page, log } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'p?')
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await expect(pane).toContainText('Needs you')
  await typeInto(page, 'claude-1', '1')
  await expect(pane).toHaveAttribute('data-status', 'working')
  await expect(pane).toContainText('Working')
  expect(readLog(log, 'claude.hooks')).not.toContain('PostToolUse')
  await app.close()
})

test('given a working session, when Claude Code finishes its turn, then it shows as idle', async () => {
  const { app, page } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'p')
  await expect(pane).toHaveAttribute('data-status', 'working')
  await typeInto(page, 'claude-1', 's')
  await expect(pane).toHaveAttribute('data-status', 'idle')
  await app.close()
})

test('given a working session, when Claude Code ends its turn on a question, then it shows Needs you', async () => {
  const { app, page } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'p')
  await expect(pane).toHaveAttribute('data-status', 'working')
  await typeInto(page, 'claude-1', 'Q')
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await expect.poll(() => page.title()).toBe('Needs you: Claude — Blueprint')
  await app.close()
})

test('given a session mid-turn, when the Developer refuses or stops Claude Code, then it shows as idle', async () => {
  const { app, page } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'p?')
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await typeInto(page, 'claude-1', 'x')
  await expect(pane).toHaveAttribute('data-status', 'idle')
  await typeInto(page, 'claude-1', 'p')
  await expect(pane).toHaveAttribute('data-status', 'working')
  await typeInto(page, 'claude-1', 'x')
  await expect(pane).toHaveAttribute('data-status', 'idle')
  await app.close()
})

test('clicking into a pane that shows Needs you keeps the mark', async () => {
  const { app, page, log } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'r')
  await typeInto(page, 'claude-1', 'p?')
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await probeCall(page, 'focus', 'shell-1')
  await probeCall(page, 'focus', 'claude-1')
  await expect.poll(() => readLog(log, 'claude.input')).toContain('\x1b[I')
  await page.waitForTimeout(300)
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await app.close()
})

test('a restarted session starts idle', async () => {
  const { app, page } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'p?')
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await typeInto(page, 'claude-1', '~')
  await expect(pane).toContainText('Claude Code exited (code 3).')
  await expect(pane).not.toHaveAttribute('data-status', /.*/)
  await pane.getByRole('button', { name: 'Restart' }).click()
  await expect(pane).toHaveAttribute('data-status', 'idle')
  await app.close()
})

test('given a working session, when Claude Code asks permission, then its tab, pane and title bar show Needs you', async () => {
  const { app, page } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  const tab = page.locator('.dv-tab', { hasText: 'Claude' })
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await expect(page.locator('.dv-tab', { hasText: 'Shell' }).getByRole('img')).toHaveCount(0)
  await typeInto(page, 'claude-1', 'p')
  await expect(tab.getByRole('img', { name: 'Working' })).toBeVisible()
  await typeInto(page, 'claude-1', '?')
  await expect(tab.getByRole('img', { name: 'Needs you' })).toBeVisible()
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await expect(page).toHaveTitle('Needs you: Claude — Blueprint')
  const native = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle())
  await expect.poll(native).toBe('Needs you: Claude — Blueprint')
  await typeInto(page, 'claude-1', 's')
  await expect(page).toHaveTitle('Blueprint')
  await app.close()
})

test('a session keeps its status after /clear', async () => {
  const { app, page, log } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'p')
  await expect(pane).toHaveAttribute('data-status', 'working')
  await typeInto(page, 'claude-1', 'c')
  await expect.poll(() => readLog(log, 'claude.hooks')).toContain('clear\n')
  await typeInto(page, 'claude-1', 'p?')
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await typeInto(page, 'claude-1', 'x')
  await expect(pane).toHaveAttribute('data-status', 'idle')
  await app.close()
})

test("moving through a prompt's options keeps Needs you", async () => {
  const { app, page } = await launch()
  const pane = page.locator('[data-tab="claude-1"]')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'p?')
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(300)
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await typeInto(page, 'claude-1', '1')
  await expect(pane).toHaveAttribute('data-status', 'working')
  await app.close()
})

test('given settings that turn off hooks, when a Claude session starts, then its pane names the setting and its file', async () => {
  const home = mkdtempSync(join(process.env.BLUEPRINT_E2E_ROOT ?? tmpdir(), 'blueprint-e2e-home-'))
  mkdirSync(join(home, '.claude'))
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ disableAllHooks: true }))
  const { app, page } = await launch({ home })
  const notice = page.locator('[data-tab="claude-1"]').getByRole('status')
  await expect(notice).toContainText(`disableAllHooks in ${join(home, '.claude', 'settings.json')}`)
  await notice.getByRole('button', { name: 'Dismiss' }).click()
  await expect(notice).toHaveCount(0)
  await app.close()
})

test('given a starting session, when Claude Code asks to trust the Folder, then it shows Needs you until the Developer answers', async () => {
  const { app, page } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  const pane = page.locator('[data-tab="claude-1"]')
  await expect(pane).toHaveAttribute('data-status', 'idle')
  await typeInto(page, 'claude-1', 'T')
  await expect(pane).toHaveAttribute('data-status', 'needs-you')
  await page.keyboard.press('Enter')
  await expect(pane).toHaveAttribute('data-status', 'idle')
  await app.close()
})
