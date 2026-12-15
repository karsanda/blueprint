import { expect, test } from '@playwright/test'
import { launch, probeScroll, probeSize, probeText, readLog, typeInto } from './launch'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function lastLine(text: string): string {
  return text.trim().split('\n').at(-1) ?? ''
}

test('given Claude Code is signed in, when the Developer opens a Folder, then a Claude session starts there', async () => {
  const { app, page, log, folder } = await launch()
  await expect.poll(() => readLog(log, 'claude.start')).not.toBe('')
  const start = JSON.parse(lastLine(readLog(log, 'claude.start')))
  expect(start.cwd).toBe(folder)
  expect(start.args[0]).toBe('--session-id')
  expect(start.args[1]).toMatch(UUID)
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await app.close()
})

test('given a running session, when the Developer types a prompt, then Claude Code receives exactly that text', async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'Fix the login bug => please')
  await expect.poll(() => readLog(log, 'claude.input')).toBe('Fix the login bug => please')
  await app.close()
})

test('given a long conversation, when the Developer scrolls back one wheel step, then the pane moves as far as a page would', async () => {
  const { app, page } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'L')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('line 500')
  const before = await probeScroll(page, 'claude-1')
  if (!before) throw new Error('claude-1 has no screen')
  const box = await page.locator('[data-tab="claude-1"] .xterm-screen').boundingBox()
  if (!box) throw new Error('claude-1 is not shown')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  // A Linux wheel step, and a touchpad's, asks a page to move 120 pixels.
  await page.mouse.wheel(0, -120)
  const rows = Math.trunc(120 / before.rowHeight)
  await expect.poll(async () => before.top - (await probeScroll(page, 'claude-1'))!.top).toBe(rows)
  await app.close()
})

test('given a program takes the mouse, when the Developer scrolls, then the program gets the wheel', async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'LM')
  await expect.poll(() => probeText(page, 'claude-1')).toContain('line 500')
  const box = await page.locator('[data-tab="claude-1"] .xterm-screen').boundingBox()
  if (!box) throw new Error('claude-1 is not shown')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, -120)
  // SGR mouse report: button 64 is the wheel turned up.
  await expect.poll(() => readLog(log, 'claude.input')).toContain('\x1b[<64;')
  await app.close()
})

test('given a Folder is open, when the Developer opens a shell, then it starts in that Folder', async () => {
  const { app, page, log, folder } = await launch()
  await expect.poll(() => readLog(log, 'fake-shell.start')).not.toBe('')
  expect(JSON.parse(lastLine(readLog(log, 'fake-shell.start'))).cwd).toBe(folder)
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
  await app.close()
})

test('given a shell, when the Developer runs a full-screen program, then it fills the tab and responds to keys', async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
  await typeInto(page, 'shell-1', 'f')
  await expect.poll(() => readLog(log, 'fake-shell.size')).not.toBe('')
  const size = await probeSize(page, 'shell-1')
  expect(lastLine(readLog(log, 'fake-shell.size'))).toBe(`${size?.cols}x${size?.rows}`)
  await expect.poll(async () => lastLine(await probeText(page, 'shell-1'))).toContain('BOTTOM')
  await typeInto(page, 'shell-1', 'x')
  await expect.poll(() => readLog(log, 'fake-shell.input')).toMatch(/fx$/)
  await app.close()
})

test('terminals draw without WebGL', async () => {
  const { app, page } = await launch({ args: ['--disable-gpu'] })
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await app.close()
})

test('only the terminals that show keep a WebGL renderer', async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
  // WebGL draws on a canvas in the terminal's screen; xterm's DOM renderer draws rows of elements.
  const webgl = (tabId: string) => page.locator(`[data-tab="${tabId}"] .xterm-screen canvas`)
  await expect(webgl('shell-1')).not.toHaveCount(0)
  await page
    .locator('.dv-groupview', { has: page.locator('.dv-tab', { hasText: 'Shell' }) })
    .getByRole('button', { name: 'New shell' })
    .click()
  await expect.poll(() => probeText(page, 'shell-2')).toContain('fake-shell ready')
  await expect(webgl('shell-2')).not.toHaveCount(0)
  await expect(webgl('shell-1')).toHaveCount(0)
  await page.locator('.dv-tab', { hasText: /^\s*Shell\s*$/ }).click()
  await expect(webgl('shell-1')).not.toHaveCount(0)
  await expect(webgl('shell-2')).toHaveCount(0)
  // It still takes keys: once dockview has shown the pane, its terminal can take the keyboard.
  const textarea = page.locator('[data-tab="shell-1"] .xterm-helper-textarea')
  await expect(async () => {
    await textarea.focus()
    await expect(textarea).toBeFocused({ timeout: 300 })
  }).toPass()
  await page.keyboard.type('x')
  await expect.poll(() => readLog(log, 'fake-shell.input')).toContain('x')
  await app.close()
})
