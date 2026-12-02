import { chmodSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launch, probeText, readLog, typeInto } from './launch'

function lines(text: string): string[] {
  return text.trim().split('\n').filter(Boolean)
}

function count(text: string, part: string): number {
  return text.split(part).length - 1
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('given Claude Code is not installed, when the Developer opens a Folder, then System explains how to install it', async () => {
  const { app, page } = await launch({ path: 'no-claude' })
  const pane = page.locator('[data-tab="claude-1"]')
  await expect(pane).toContainText('Claude Code is not installed, or Blueprint cannot find it on your PATH.')
  await expect(pane).toContainText(
    'Install it with: curl -fsSL https://claude.ai/install.sh | bash — then press Restart.',
  )
  await expect(pane.getByRole('button', { name: 'Restart' })).toBeVisible()
  await app.close()
})

test('given a running session, when Claude Code exits, then System keeps its output and offers a restart', async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', '~')
  const pane = page.locator('[data-tab="claude-1"]')
  await expect(pane).toContainText('Claude Code exited (code 3).')
  expect(await probeText(page, 'claude-1')).toContain('claude ready')

  await pane.getByRole('button', { name: 'Restart' }).click()
  await expect.poll(() => lines(readLog(log, 'claude.start')).length).toBe(2)
  const [first, second] = lines(readLog(log, 'claude.start')).map((l) => JSON.parse(l).args[1])
  expect(second).not.toBe(first)
  await expect.poll(async () => count(await probeText(page, 'claude-1'), 'claude ready')).toBe(2)
  await expect(pane.getByRole('button', { name: 'Restart' })).toBeHidden()
  await app.close()
})

test('given a shell, when it exits, then System offers a new shell in the same tab', async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
  await typeInto(page, 'shell-1', '~')
  const pane = page.locator('[data-tab="shell-1"]')
  await expect(pane).toContainText('Shell exited (code 3).')

  await pane.getByRole('button', { name: 'New shell' }).click()
  await expect.poll(() => lines(readLog(log, 'fake-shell.start')).length).toBe(2)
  await expect.poll(async () => count(await probeText(page, 'shell-1'), 'fake-shell ready')).toBe(2)
  await app.close()
})

test('quitting leaves no terminal processes behind', async () => {
  const { app, log } = await launch()
  await expect
    .poll(() => readLog(log, 'claude.start') !== '' && readLog(log, 'fake-shell.start') !== '')
    .toBe(true)
  const pids = ['claude.start', 'fake-shell.start'].map(
    (f) => JSON.parse(lines(readLog(log, f))[0] ?? '{}').pid,
  )
  await app.close()
  await expect.poll(() => pids.some(alive), { timeout: 3000 }).toBe(false)
})

test('quitting still ends the app when a Folder fails to close', async () => {
  test.skip(process.getuid?.() === 0, 'root may remove a file from a folder it cannot write')
  const { app, log } = await launch()
  await expect
    .poll(() => readLog(log, 'claude.start') !== '' && readLog(log, 'fake-shell.start') !== '')
    .toBe(true)
  const pids = ['claude.start', 'fake-shell.start'].map(
    (f) => JSON.parse(lines(readLog(log, f))[0] ?? '{}').pid,
  )
  // A lock file Blueprint cannot remove makes the Folder's runtime throw as it ends.
  const locks = join(await app.evaluate(({ app: main }) => main.getPath('userData')), 'locks')
  chmodSync(locks, 0o555)
  let timer: NodeJS.Timeout | undefined
  try {
    const exited = new Promise((resolve) => app.process().once('exit', resolve))
    const closing = app.close().catch(() => undefined)
    // Bounded, so a hang still reaches the finally: the run's temp dir cannot be removed with the lock dir read-only.
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve('still running after 10 s'), 10_000)
    })
    expect(await Promise.race([exited, late])).toBe(0)
    await closing
    await expect.poll(() => pids.some(alive), { timeout: 3000 }).toBe(false)
  } finally {
    clearTimeout(timer)
    chmodSync(locks, 0o755)
  }
})

test('a quit prints each step up to the process exit, for the launch log (#74)', async () => {
  const { app } = await launch()
  const child = app.process()
  let out = ''
  child.stdout?.on('data', (chunk: Buffer) => (out += chunk.toString()))
  // Emitted once the process has ended and its output is read to the end.
  const closed = new Promise((resolve) => child.once('close', resolve))
  await app.close()
  await closed
  const steps = ['before quit', 'will quit', 'exit, code 0', 'quit, code 0']
  const printed = lines(out)
    .map((line) => line.replace('[blueprint] ', ''))
    .filter((line) => steps.includes(line))
  expect(printed.slice(0, 2)).toEqual(['before quit', 'will quit'])
  // Electron emits Node's exit before its own quit event, on Linux at least.
  expect(printed.slice(2).sort()).toEqual(['exit, code 0', 'quit, code 0'])
})
