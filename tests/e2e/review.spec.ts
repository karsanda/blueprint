import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import type { ReviewState } from '../../src/shared/api'
import {
  dropTab,
  gitFolder,
  gitIn,
  lastReview,
  launch,
  probeText,
  readLog,
  typeInto,
  watchReview,
} from './launch'

function paths(state: ReviewState | undefined): [string, boolean][] | undefined {
  return state?.kind === 'changes'
    ? state.changes.map((c): [string, boolean] => [c.path, c.by.length > 0])
    : undefined
}

test("Claude's edits after a prompt reach the review", async () => {
  const { app, page } = await launch({ folder: gitFolder() })
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await watchReview(page)
  await typeInto(page, 'claude-1', 'pww')
  await expect
    .poll(async () => paths(await lastReview(page)))
    .toEqual([
      ['claude-1.txt', true],
      ['claude-2.txt', true],
    ])
  await app.close()
})

test("a file Claude's shell command makes is Claude's", async () => {
  const { app, page } = await launch({ folder: gitFolder() })
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await watchReview(page)
  await typeInto(page, 'claude-1', 'pb')
  await expect.poll(async () => paths(await lastReview(page))).toEqual([['bash-made.txt', true]])
  await app.close()
})

test("given Claude Code changes a file through another program's tool, when the Developer views the list, then it shows as Claude's", async () => {
  const { app, page } = await launch({ folder: gitFolder() })
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await watchReview(page)
  await typeInto(page, 'claude-1', 'pm')
  await expect.poll(async () => paths(await lastReview(page))).toEqual([['mcp-made.txt', true]])
  await app.close()
})

test("Claude Code's own message does not start a new turn", async () => {
  const { app, page, log } = await launch({ folder: gitFolder() })
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await watchReview(page)
  await typeInto(page, 'claude-1', 'pwg')
  await expect
    .poll(() => readLog(log, 'claude.hooks'))
    .toBe('UserPromptSubmit 204\nPostToolUse 204\nUserPromptSubmit 204\n')
  await typeInto(page, 'claude-1', 's')
  await expect.poll(() => readLog(log, 'claude.hooks')).toContain('Stop 204')
  await expect.poll(async () => paths(await lastReview(page))).toEqual([['claude-1.txt', true]])
  await app.close()
})

test("Blueprint's snapshots write nothing into the Folder's repository", async () => {
  const folder = gitFolder()
  const objects = (): string[] =>
    readdirSync(join(folder, '.git/objects'), { recursive: true }).map(String).toSorted()
  const before = {
    objects: objects(),
    index: statSync(join(folder, '.git/index')).mtimeMs,
  }
  const { app, page } = await launch({ folder })
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await watchReview(page)
  await typeInto(page, 'claude-1', 'pws')
  await expect.poll(async () => paths(await lastReview(page))).toEqual([['claude-1.txt', true]])
  expect(objects()).toEqual(before.objects)
  expect(statSync(join(folder, '.git/index')).mtimeMs).toBe(before.index)
  await app.close()
})

test('a Folder outside Git still gets every hook answered', async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await watchReview(page)
  await typeInto(page, 'claude-1', 'p')
  await expect.poll(() => readLog(log, 'claude.hooks')).toBe('UserPromptSubmit 204\n')
  await expect
    .poll(() => lastReview(page))
    .toEqual({
      kind: 'no-git',
      message: 'Review needs Git. This Folder is not a Git repository.',
    })
  await app.close()
})

const rowsOf = (page: Page) => page.locator('[data-tab="changes"] [data-path]')
const rowPaths = (page: Page) =>
  rowsOf(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-path')))

async function readyClaude(page: Page): Promise<void> {
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
}

test('given a Folder opened for the first time, when it shows, then Claude sits over the shell on the left and Changes on the right', async () => {
  const { app, page } = await launch({ folder: gitFolder() })
  await readyClaude(page)
  const group = (title: string) =>
    page.locator('.dv-groupview', {
      has: page.locator('.dv-tab', { hasText: title }),
    })
  const box = async (title: string) => (await group(title).boundingBox())!
  const dock = (await page.locator('.dv-dockview').first().boundingBox())!
  const [changes, claude, shell] = [await box('Changes'), await box('Claude'), await box('Shell')]
  expect(Math.abs(claude.x - dock.x)).toBeLessThanOrEqual(10)
  expect(Math.abs(shell.x - claude.x)).toBeLessThanOrEqual(10)
  expect(shell.y).toBeGreaterThan(claude.y + claude.height - 10)
  expect(changes.x).toBeGreaterThanOrEqual(claude.x + claude.width - 10)
  expect(Math.abs(changes.y - dock.y)).toBeLessThanOrEqual(10)
  expect(Math.abs(changes.height - dock.height)).toBeLessThanOrEqual(10)
  expect(Math.abs(changes.x + changes.width - (dock.x + dock.width))).toBeLessThanOrEqual(10)
  expect(Math.abs(changes.width - dock.width / 2)).toBeLessThanOrEqual(20)
  await expect(page.locator('[data-tab="changes"]')).toHaveAttribute('data-arrangement', 'above')
  await app.close()
})

test('given the Developer sent a prompt, when Claude edits two files, then the list shows exactly those two files', async () => {
  const { app, page } = await launch({ folder: gitFolder() })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'pww')
  await expect.poll(() => rowPaths(page)).toEqual(['claude-1.txt', 'claude-2.txt'])
  for (const row of await rowsOf(page).all())
    await expect(row.getByRole('img', { name: 'Claude' })).toBeVisible()
  await app.close()
})

test("given the Developer edited a file before the prompt, when Claude edits another file, then only Claude's file is listed", async () => {
  const folder = gitFolder()
  const { app, page } = await launch({ folder })
  await readyClaude(page)
  appendFileSync(join(folder, 'notes.txt'), 'by the developer\n')
  await typeInto(page, 'claude-1', 'pw')
  await expect.poll(() => rowPaths(page)).toEqual(['claude-1.txt'])
  await app.close()
})

test('given a formatter changes a file mid-turn, when the Developer views the list, then it shows as changed outside Claude', async () => {
  const folder = gitFolder()
  const { app, page } = await launch({ folder })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'pw')
  await expect.poll(() => rowPaths(page)).toEqual(['claude-1.txt'])
  writeFileSync(join(folder, 'README.md'), 'formatted\n')
  const readme = page.locator('[data-tab="changes"] [data-path="README.md"]')
  await expect(readme).toHaveAttribute('data-by', 'outside', { timeout: 5000 })
  await expect(readme.getByRole('img', { name: 'Changed outside Claude' })).toBeVisible()
  await expect(page.locator('[data-tab="changes"] [data-path="claude-1.txt"]')).toHaveAttribute(
    'data-by',
    'claude',
  )
  await app.close()
})

test('given Claude changed a file, when the Developer pulls commits into the Folder, then the files the pull brought in are not listed', async () => {
  const folder = gitFolder()
  const upstream = mkdtempSync(join(tmpdir(), 'blueprint-e2e-upstream-'))
  gitIn(upstream, 'clone', '-q', folder, '.')
  const { app, page } = await launch({ folder })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'pw')
  await expect.poll(() => rowPaths(page)).toEqual(['claude-1.txt'])
  // The Developer commits Claude's file, then pulls a teammate's commits with rebase.
  gitIn(folder, 'add', 'claude-1.txt')
  gitIn(folder, 'commit', '-q', '-m', 'Claude')
  writeFileSync(join(upstream, 'notes.txt'), 'notes: from a teammate\n')
  writeFileSync(join(upstream, 'teammate.txt'), 'new\n')
  gitIn(upstream, 'add', '-A')
  gitIn(upstream, 'commit', '-q', '-m', 'Teammate')
  gitIn(folder, 'pull', '-q', '--rebase', upstream, 'HEAD')
  // A file written after the pull shows the list is read after it.
  writeFileSync(join(folder, 'later.txt'), 'later\n')
  await expect.poll(() => rowPaths(page), { timeout: 10_000 }).toEqual(['claude-1.txt', 'later.txt'])
  await expect(page.locator('[data-tab="changes"] [data-path="claude-1.txt"]')).toHaveAttribute(
    'data-by',
    'claude',
  )
  await app.close()
})

test('given the Folder is not under Git, when the Developer opens the review, then System explains that review needs Git', async () => {
  const { app, page } = await launch()
  await expect(page.locator('[data-tab="changes"]')).toContainText(
    'Review needs Git. This Folder is not a Git repository.',
  )
  await app.close()
})

test('This turn says there is no prompt yet before the first prompt', async () => {
  const { app, page } = await launch({ folder: gitFolder() })
  await readyClaude(page)
  await expect(page.locator('[data-tab="changes"]')).toContainText(
    'No prompt yet. Changes show here after your first prompt.',
  )
  await app.close()
})

test('given two prompts in one session, when the Developer chooses This session, then Changes from both turns are listed', async () => {
  const { app, page } = await launch({ folder: gitFolder() })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'pwsp')
  await typeInto(page, 'claude-1', 'w')
  await expect.poll(() => rowPaths(page)).toEqual(['claude-2.txt'])
  const session = page.getByRole('button', { name: 'This session' })
  await session.click()
  await expect.poll(() => rowPaths(page)).toEqual(['claude-1.txt', 'claude-2.txt'])
  await expect(session).toHaveAttribute('aria-pressed', 'true')
  await app.close()
})

test("given a session's Changes, when the Developer clears the conversation, then This session still lists them", async () => {
  const { app, page, log } = await launch({ folder: gitFolder() })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'pwsc')
  // The fake clears only after the posts typed before it, as Claude Code would.
  await expect
    .poll(() => readLog(log, 'claude.hooks'))
    .toBe('UserPromptSubmit 204\nPostToolUse 204\nStop 204\nSessionEnd 204\nclear\n')
  await typeInto(page, 'claude-1', 'pw')
  await page.getByRole('button', { name: 'This session' }).click()
  await expect.poll(() => rowPaths(page)).toEqual(['claude-1.txt', 'claude-2.txt'])
  await app.close()
})

test('the review stops refreshing while the Changes pane is hidden', async () => {
  const folder = gitFolder()
  const { app, page, log } = await launch({ folder })
  await readyClaude(page)
  // A window coming to the front refreshes even a hidden pane, by design: the pane may show in a pop-out while
  // the main window is hidden (popout.spec.ts checks it). Where windows show, as on macOS, that focus can come
  // late, after the write below (#115). This test is about the 2-second refresh, so focus is taken out of play.
  await app.evaluate(({ app: electron }) => electron.removeAllListeners('browser-window-focus'))
  const target = (await page
    .locator('.dv-groupview', { has: page.locator('.dv-tab', { hasText: 'Shell' }) })
    .locator('.dv-content-container')
    .boundingBox())!
  await dropTab(page, 'Changes', target.x + target.width / 2, target.y + target.height / 2)
  await expect(
    page.locator('.dv-groupview', { has: page.locator('.dv-tab', { hasText: 'Changes' }) }),
  ).toContainText('Shell')
  await page.locator('.dv-tab', { hasText: 'Shell' }).click()
  await expect(page.locator('[data-tab="changes"]')).toBeHidden()
  await page.evaluate(() => {
    window.reviewStates = []
    window.blueprint.onReviewUpdate((state) => window.reviewStates?.push(state))
  })
  await typeInto(page, 'claude-1', 'p')
  await expect.poll(() => readLog(log, 'claude.hooks')).toContain('UserPromptSubmit 204')
  // The prompt refreshes the review even while the pane is hidden. Its look at the Folder may come after the
  // hook's reply, so the file changes only once that refresh has sent its list.
  const states = () => page.evaluate(() => (window.reviewStates ?? []).map((s) => s.kind))
  await expect.poll(states).toContain('changes')
  writeFileSync(join(folder, 'README.md'), 'changed while hidden\n')
  // As macOS may: a late focus, which must change nothing now.
  await app.evaluate(({ app: electron }) => electron.emit('browser-window-focus'))
  await page.waitForTimeout(3000)
  const listed = () =>
    page.evaluate(() =>
      (window.reviewStates ?? []).flatMap((s) => (s.kind === 'changes' ? s.changes.map((c) => c.path) : [])),
    )
  expect(await listed()).not.toContain('README.md')
  await page.locator('.dv-tab', { hasText: 'Changes' }).click()
  await expect.poll(listed, { timeout: 5000 }).toContain('README.md')
  await app.close()
})

const diffRows = (page: Page, kind: 'add' | 'del') =>
  page.locator(`[data-tab="changes"] [data-part="difference"] .bp-diff-row[data-kind="${kind}"]`)
const pick = (page: Page, path: string) => page.locator(`[data-tab="changes"] [data-path="${path}"]`).click()

test('given a listed file, when the Developer picks it, then the difference shows its added and removed lines', async () => {
  const { app, page } = await launch({ folder: gitFolder() })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'pe')
  await pick(page, 'notes.txt')
  await expect(diffRows(page, 'del')).toContainText('notes: first line')
  await expect(diffRows(page, 'add')).toContainText('notes: changed by Claude')
  await expect(page.locator('[data-tab="changes"] [data-part="difference"] svg.bp-cloud')).toHaveCount(1)
  await app.close()
})

test('a change outside Claude has no revision cloud', async () => {
  const folder = gitFolder()
  const { app, page, log } = await launch({ folder })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'p')
  await expect.poll(() => readLog(log, 'claude.hooks')).toContain('UserPromptSubmit 204')
  writeFileSync(join(folder, 'README.md'), '# Test Folder\n\nEdited by the Developer.\n')
  await pick(page, 'README.md')
  await expect(diffRows(page, 'add')).toContainText('Edited by the Developer.')
  await expect(page.locator('[data-tab="changes"] [data-part="difference"] svg.bp-cloud')).toHaveCount(0)
  await app.close()
})

test('the difference follows a file that changes again', async () => {
  const folder = gitFolder()
  const { app, page } = await launch({ folder })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'pe')
  await pick(page, 'notes.txt')
  await expect(diffRows(page, 'add')).toContainText('notes: changed by Claude')
  appendFileSync(join(folder, 'notes.txt'), 'notes: third line\n')
  await expect(diffRows(page, 'add').filter({ hasText: 'notes: third line' })).toHaveCount(1, {
    timeout: 5000,
  })
  await app.close()
})

test('the difference follows a file that changes again with the same counts', async () => {
  const folder = gitFolder()
  const { app, page } = await launch({ folder })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'pe')
  await pick(page, 'notes.txt')
  await expect(diffRows(page, 'add')).toContainText('notes: changed by Claude')
  const notes = join(folder, 'notes.txt')
  writeFileSync(
    notes,
    readFileSync(notes, 'utf8').replace('notes: changed by Claude', 'notes: changed again'),
  )
  await expect(diffRows(page, 'add')).toContainText('notes: changed again', { timeout: 5000 })
  await app.close()
})

test('a new file and a deleted file show whole, and a binary file says so', async () => {
  const folder = gitFolder()
  const { app, page, log } = await launch({ folder })
  await readyClaude(page)
  await typeInto(page, 'claude-1', 'p')
  await expect.poll(() => readLog(log, 'claude.hooks')).toContain('UserPromptSubmit 204')
  writeFileSync(join(folder, 'new.txt'), 'alpha\nbeta\n')
  await pick(page, 'new.txt')
  await expect(diffRows(page, 'add')).toHaveCount(2)
  rmSync(join(folder, 'README.md'))
  await pick(page, 'README.md')
  await expect(diffRows(page, 'del')).toHaveCount(3)
  writeFileSync(join(folder, 'image.bin'), Buffer.from([0, 1, 0, 2, 0, 3]))
  await pick(page, 'image.bin')
  await expect(page.locator('[data-tab="changes"] [data-part="difference"]')).toContainText('Binary file.')
  await app.close()
})

test("given a session's Changes, when the Developer reopens the Folder, then This session still lists them as Claude's", async () => {
  // Two launches, and on macOS CI the first app's process sometimes takes 15 s or more to end after it quits (#74).
  test.setTimeout(60_000)
  const folder = gitFolder()
  const first = await launch({ folder })
  await readyClaude(first.page)
  await typeInto(first.page, 'claude-1', 'pw')
  await expect.poll(() => rowPaths(first.page)).toEqual(['claude-1.txt'])
  // Let the tab save its conversation with the layout before Blueprint closes.
  await first.page.waitForTimeout(1000)
  await first.app.close()
  const second = await launch({ folder, home: first.home })
  try {
    await readyClaude(second.page)
    await expect.poll(() => probeText(second.page, 'claude-1')).toContain('resumed')
    await second.page.getByRole('button', { name: 'This session' }).click()
    await expect.poll(() => rowPaths(second.page)).toEqual(['claude-1.txt'])
    await expect(second.page.locator('[data-tab="changes"] [data-path="claude-1.txt"]')).toContainText('●')
  } finally {
    await second.app.close()
  }
})

test("given Git reads the Folder slowly, when the Developer sends a prompt, then Changes says Claude's first changes may be missing", async () => {
  test.setTimeout(60_000)
  // A git whose next add after the flag file appears ends 9 seconds after it read the Folder, past the 8-second
  // hold. Only one: a poll's snapshot may take it, and the turn base then waits behind it, which is late too.
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  const dir = mkdtempSync(join(tmpdir(), 'blueprint-e2e-slow-git-'))
  const slow = join(dir, 'slow')
  writeFileSync(
    join(dir, 'git'),
    `#!/bin/sh\n${realGit} "$@"\ns=$?\nif [ "$1" = add ] && rm '${slow}' 2>/dev/null; then sleep 9; fi\nexit $s\n`,
  )
  chmodSync(join(dir, 'git'), 0o755)
  const fixtures = join(__dirname, 'fixtures', 'bin')
  const { app, page } = await launch({
    folder: gitFolder(),
    env: { PATH: [dir, fixtures, process.env['PATH'] ?? ''].join(delimiter) },
  })
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await expect(page.locator('[data-tab="changes"]')).toContainText('No prompt yet')
  writeFileSync(slow, '')
  await typeInto(page, 'claude-1', 'p')
  await expect(page.locator('[data-tab="changes"] [role="note"]')).toHaveText(
    "Git read this Folder slowly, so Claude's first changes in this turn may be missing.",
    { timeout: 20_000 },
  )
  await app.close()
})
