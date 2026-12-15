import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, test } from '@playwright/test'
import {
  groupWith,
  keepKeyTrails,
  launch,
  type Launched,
  probeSize,
  probeText,
  readLog,
  ready,
  shownNotifications,
  stubDesktop,
  typeInto,
} from './launch'

keepKeyTrails()

function jsonField(json: string, key: string): unknown {
  const parsed: unknown = JSON.parse(json)
  return typeof parsed === 'object' && parsed !== null
    ? Object.entries(parsed).find(([k]) => k === key)?.[1]
    : undefined
}

const VERSION = String(jsonField(readFileSync(join(__dirname, '../../package.json'), 'utf8'), 'version'))

/** The arguments a fake claude started with, from one line of its start log. */
const argsOf = (line: string): unknown => jsonField(line, 'args')

async function openSettings(run: Launched): Promise<Locator> {
  const button = run.shell.getByRole('button', { name: 'Settings' })
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
  const settings = run.shell.getByRole('region', { name: 'Settings' })
  await expect(settings).toBeVisible()
  return settings
}

async function closeSettings(run: Launched): Promise<void> {
  await run.shell.getByRole('button', { name: 'Done' }).click()
  await expect(run.shell.getByRole('region', { name: 'Settings' })).toHaveCount(0)
}

const zoomOf = (run: Launched): Promise<number[]> =>
  run.app.evaluate(({ webContents }) => webContents.getAllWebContents().map((c) => c.getZoomFactor()))

test('given a Folder shows, when the Developer picks Larger text, then the terminals draw larger and fit fewer columns', async () => {
  const run = await launch()
  await ready(run.page)
  await expect.poll(() => probeText(run.page, 'claude-1')).toContain('claude ready')
  const before = await probeSize(run.page, 'claude-1')
  const settings = await openSettings(run)
  await settings.getByRole('radio', { name: 'Larger' }).click()
  await expect(settings.getByRole('radio', { name: 'Larger' })).toBeChecked()
  await expect.poll(() => zoomOf(run)).toEqual(expect.arrayContaining([1.15]))
  expect(new Set(await zoomOf(run))).toEqual(new Set([1.15]))
  await closeSettings(run)
  await expect.poll(async () => (await probeSize(run.page, 'claude-1'))?.cols).toBeLessThan(before?.cols ?? 0)
  // The program hears of its new size, so it redraws to fit.
  await expect.poll(() => readLog(run.log, 'claude.size')).not.toBe('')
  await run.app.close()
})

test('given the Developer picked Larger text, when they start Blueprint again, then it opens with Larger text', async () => {
  const first = await launch()
  await ready(first.page)
  const settings = await openSettings(first)
  await settings.getByRole('radio', { name: 'Larger' }).click()
  await expect.poll(() => zoomOf(first)).toEqual(expect.arrayContaining([1.15]))
  await first.app.close()
  const second = await launch({ folder: first.folder, home: first.home })
  try {
    await ready(second.page)
    await expect.poll(async () => new Set(await zoomOf(second))).toEqual(new Set([1.15]))
    await expect((await openSettings(second)).getByRole('radio', { name: 'Larger' })).toBeChecked()
  } finally {
    await second.app.close()
  }
})

test('given the Developer turned notifications off, when a session needs them while the window is not in front, then no desktop notification appears and the tab shows Needs you', async () => {
  const run = await launch()
  await expect.poll(() => probeText(run.page, 'claude-1')).toContain('claude ready')
  const settings = await openSettings(run)
  const toggle = settings.getByRole('checkbox', { name: /desktop notification/ })
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await closeSettings(run)
  await stubDesktop(run.app, { focused: false })
  await typeInto(run.page, 'claude-1', 'p?')
  await expect(run.page.locator('[data-tab="claude-1"]')).toHaveAttribute('data-status', 'needs-you')
  await run.page.waitForTimeout(300)
  expect(await shownNotifications(run.app)).toEqual([])
  await run.app.close()
})

test('given the Developer turned notifications off, when they start Blueprint again, then notifications are still off', async () => {
  const first = await launch()
  await ready(first.page)
  const toggle = (await openSettings(first)).getByRole('checkbox', { name: /desktop notification/ })
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await first.app.close()
  const second = await launch({ folder: first.folder, home: first.home })
  try {
    await ready(second.page)
    await expect(
      (await openSettings(second)).getByRole('checkbox', { name: /desktop notification/ }),
    ).not.toBeChecked()
  } finally {
    await second.app.close()
  }
})

test('given the Developer set the Claude options to --model opus, when they open a new Claude session, then Claude Code starts with --model opus', async () => {
  const run = await launch()
  await ready(run.page)
  await expect.poll(() => probeText(run.page, 'claude-1')).toContain('claude ready')
  const settings = await openSettings(run)
  await settings.getByRole('textbox', { name: 'Claude options' }).fill('--model opus')
  await settings.getByRole('button', { name: 'Save options' }).click()
  await expect(settings.getByText('New Claude sessions start with these options.')).toBeVisible()
  await closeSettings(run)
  await groupWith(run.page, 'Claude').getByRole('button', { name: 'New Claude session' }).click()
  await expect.poll(() => readLog(run.log, 'claude2.start')).not.toBe('')
  expect(argsOf(readLog(run.log, 'claude2.start').trim())).toEqual(
    expect.arrayContaining(['--model', 'opus']),
  )
  const started = argsOf(readLog(run.log, 'claude2.start').trim())
  expect(Array.isArray(started) && started.slice(-2)).toEqual(['--model', 'opus'])
  // The session that already ran keeps what it started with.
  expect(argsOf(readLog(run.log, 'claude.start').trim().split('\n')[0] ?? '{}')).not.toContain('--model')
  await run.app.close()
})

test('given the Developer types --resume as a Claude option, when they save it, then Settings say Blueprint sets that option itself and keep the options as they were', async () => {
  const run = await launch()
  await ready(run.page)
  const settings = await openSettings(run)
  const field = settings.getByRole('textbox', { name: 'Claude options' })
  await field.fill('--model opus')
  await settings.getByRole('button', { name: 'Save options' }).click()
  await expect(settings.getByText('New Claude sessions start with these options.')).toBeVisible()
  await field.fill('--model opus --resume')
  await field.press('Enter')
  await expect(
    settings.getByText('Blueprint sets --resume itself, so it cannot be a Claude option.'),
  ).toBeVisible()
  expect(await run.shell.evaluate(() => window.blueprint.getPreferences())).toMatchObject({
    claudeOptions: '--model opus',
  })
  await run.app.close()
})

test("given Claude Code is installed, when the Developer opens Settings, then About shows Blueprint's version and Claude Code's version", async () => {
  const run = await launch()
  await ready(run.page)
  const about = (await openSettings(run)).getByRole('group', { name: 'About' })
  await expect(about).toContainText(VERSION)
  await expect(about).toContainText('9.9.9 (Claude Code)')
  await expect(about).toContainText(join('fixtures', 'bin', 'claude'))
  await run.app.close()
})

test('given Claude Code is missing, when the Developer opens Settings, then About says Blueprint cannot find Claude Code', async () => {
  const run = await launch({ path: 'no-claude' })
  await expect.poll(() => probeText(run.page, 'shell-1')).toContain('ready')
  const about = (await openSettings(run)).getByRole('group', { name: 'About' })
  await expect(about).toContainText('Blueprint cannot find Claude Code on your PATH.')
  await run.app.close()
})

/** The path of this launch's log, as About names it. */
async function logPath(run: Launched): Promise<string> {
  const about = (await openSettings(run)).getByRole('group', { name: 'About' })
  const named = about.getByTestId('log-path')
  await expect(named).toHaveText(/\.log$/)
  return (await named.textContent())?.trim() ?? ''
}

test("given Blueprint started, when the Developer opens Settings, then About names this launch's log, which holds the versions", async () => {
  const run = await launch()
  await ready(run.page)
  const path = await logPath(run)
  await expect.poll(() => readFileSync(path, 'utf8')).toContain('9.9.9 (Claude Code)')
  const log = readFileSync(path, 'utf8')
  expect(log).toContain(`Blueprint ${VERSION}`)
  expect(log).toContain('Electron ')
  await run.app.close()
})

test('given a Claude session printed text and exited, when the Developer reads the log, then it shows the exit code and none of the text', async () => {
  const run = await launch()
  await ready(run.page)
  await typeInto(run.page, 'claude-1', '~')
  const path = await logPath(run)
  await expect.poll(() => readFileSync(path, 'utf8')).toMatch(/claude-1 exited, code 3/)
  const log = readFileSync(path, 'utf8')
  expect(log).toMatch(/claude-1 started/)
  // What Claude Code printed stays out.
  expect(log).not.toContain('claude ready')
  await run.app.close()
})

test('given About names the log, when the Developer picks Show log, then System shows the log file in its folder', async () => {
  const run = await launch()
  await ready(run.page)
  await run.app.evaluate(({ shell }) => {
    globalThis.shownItems = []
    shell.showItemInFolder = (path: string) => void globalThis.shownItems?.push(path)
  })
  const path = await logPath(run)
  await run.shell.getByRole('button', { name: 'Show log' }).click()
  await expect.poll(() => run.app.evaluate(() => globalThis.shownItems)).toEqual([path])
  await run.app.close()
})
