import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type ElectronApplication, expect, test } from '@playwright/test'
import { changeRow, launch, launchPrompted, popouts, probeCall, probeText, readLog, typeInto } from './launch'

async function keepingClipboard(app: ElectronApplication, body: () => Promise<void>): Promise<void> {
  const saved = await app.evaluate(({ clipboard }) => clipboard.readText())
  try {
    await body()
  } finally {
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), saved)
  }
}

test('given a shell, when the Developer pastes text, then the shell receives that text', async () => {
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
  await keepingClipboard(app, async () => {
    await app.evaluate(({ clipboard }) => clipboard.writeText('echo pasted'))
    await probeCall(page, 'focus', 'shell-1')
    await page.keyboard.press('Control+Shift+V')
    await expect.poll(() => readLog(log, 'fake-shell.input')).toBe('echo pasted')
  })
  await app.close()
})

test('given selected text in a shell, when the Developer presses the usual copy key, then the text is on the clipboard', async () => {
  const { app, page } = await launch()
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
  await keepingClipboard(app, async () => {
    await probeCall(page, 'selectAll', 'shell-1')
    await probeCall(page, 'focus', 'shell-1')
    await page.keyboard.press('Control+Shift+C')
    await expect
      .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
      .toContain('fake-shell ready')
  })
  await app.close()
})

test('given a program in a shell, when the Developer presses a key Blueprint does not use, then the program receives it', async () => {
  const { app, page, log } = await launch()
  // Ubuntu has no app menu; the macOS one has no Close Window or Reload, so Ctrl+W and Ctrl+R stay free there too.
  if (process.platform !== 'darwin') {
    expect(await app.evaluate(({ Menu }) => Menu.getApplicationMenu() === null)).toBe(true)
  }
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
  await typeInto(page, 'claude-1', 'a')
  await page.keyboard.press('Control+W')
  await page.keyboard.press('Control+R')
  await expect.poll(() => readLog(log, 'claude.input')).toBe('a\x17\x12')
  expect(popouts(app)).toHaveLength(0)
  await app.close()
})

test('Cmd+V pastes into a terminal on macOS', async () => {
  test.skip(process.platform !== 'darwin', 'Cmd+V and the Edit menu are macOS only')
  const { app, page, log } = await launch()
  await expect.poll(() => probeText(page, 'shell-1')).toContain('fake-shell ready')
  await keepingClipboard(app, async () => {
    await app.evaluate(({ clipboard }) => clipboard.writeText('echo cmd pasted'))
    await probeCall(page, 'focus', 'shell-1')
    // What the Edit menu's Paste item, and so Cmd+V, does.
    await app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .find((w) => w.getURL().includes('index.html?folder='))
        ?.paste(),
    )
    await expect.poll(() => readLog(log, 'fake-shell.input')).toBe('echo cmd pasted')
  })
  await app.close()
})

test('the macOS menu is installed', async () => {
  test.skip(process.platform !== 'darwin', 'Ubuntu has no app menu')
  const { app } = await launch()
  const labels = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.map((i) => i.label) ?? [])
  expect(labels).toEqual(['Blueprint', 'File', 'Edit', 'Window'])
  await app.close()
})

// Here, with the other clipboard tests, so none runs beside another.
test("given a Change in a subfolder, when the Developer picks Copy path, then the clipboard holds its path from the Folder's root", async () => {
  const { app, page, folder } = await launchPrompted()
  mkdirSync(join(folder, 'src', 'deep'), { recursive: true })
  writeFileSync(join(folder, 'src', 'deep', 'made.txt'), 'made\n')
  await keepingClipboard(app, async () => {
    await app.evaluate(({ clipboard }) => clipboard.writeText(''))
    await changeRow(page, 'src/deep/made.txt').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Copy path' }).click()
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('src/deep/made.txt')
  })
  await app.close()
})
