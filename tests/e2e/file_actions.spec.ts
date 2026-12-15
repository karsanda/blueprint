import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { changeRow, launchPrompted, popOut } from './launch'

/** Keeps the desktop's apps and file manager out of the tests; `answer` is what opening a file says. */
async function stubOpen(app: ElectronApplication, answer = ''): Promise<void> {
  await app.evaluate(({ shell }, problem) => {
    globalThis.openedPaths = []
    globalThis.shownItems = []
    shell.openPath = async (path: string) => {
      globalThis.openedPaths?.push(path)
      return problem
    }
    shell.showItemInFolder = (path: string) => void globalThis.shownItems?.push(path)
  }, answer)
}

const item = (page: Page, name: string) => page.getByRole('menuitem', { name })

test('given a Change in the list, when the Developer right-clicks it and picks Open, then the operating system opens that file', async () => {
  const { app, page, folder } = await launchPrompted()
  await stubOpen(app)
  writeFileSync(join(folder, 'notes.txt'), 'notes: edited\n')
  await changeRow(page, 'notes.txt').click({ button: 'right' })
  await item(page, 'Open').click()
  await expect.poll(() => app.evaluate(() => globalThis.openedPaths)).toEqual([join(folder, 'notes.txt')])
  await expect(item(page, 'Open')).toBeHidden()
  await app.close()
})

test('given a Change in the list, when the Developer picks Show in folder from its menu button, then the file manager shows that file', async () => {
  const { app, page, folder } = await launchPrompted()
  await stubOpen(app)
  writeFileSync(join(folder, 'notes.txt'), 'notes: edited\n')
  const row = changeRow(page, 'notes.txt')
  await row.hover()
  await row.getByRole('button', { name: 'File menu' }).click()
  await item(page, 'Show in folder').click()
  await expect.poll(() => app.evaluate(() => globalThis.shownItems)).toEqual([join(folder, 'notes.txt')])
  await app.close()
})

test('given a deleted file in the list, when the Developer opens its menu, then only Copy path can be picked', async () => {
  const { app, page, folder } = await launchPrompted()
  await stubOpen(app)
  rmSync(join(folder, 'README.md'))
  await changeRow(page, 'README.md').click({ button: 'right' })
  await expect(item(page, 'Open')).toBeDisabled()
  await expect(item(page, 'Show in folder')).toBeDisabled()
  await expect(item(page, 'Copy path')).toBeEnabled()
  await app.close()
})

test('given the desktop has no app for the file, when the Developer picks Open, then the pane says it could not open it', async () => {
  const { app, page, folder } = await launchPrompted()
  await stubOpen(app, 'No application is registered as handling this file')
  mkdirSync(join(folder, 'data'))
  writeFileSync(join(folder, 'data', 'table.qqz'), 'rows\n')
  await changeRow(page, 'data/table.qqz').click({ button: 'right' })
  await item(page, 'Open').click()
  await expect(page.locator('[data-tab="changes"] [role="alert"]')).toContainText(
    'Blueprint could not open data/table.qqz',
  )
  await app.close()
})

test("a Change's menu opens in a pop-out's own window", async () => {
  const { app, page, folder } = await launchPrompted()
  await stubOpen(app)
  writeFileSync(join(folder, 'notes.txt'), 'notes: edited\n')
  await expect(changeRow(page, 'notes.txt')).toBeVisible()
  const pop = await popOut(app, page, 'Changes')
  await changeRow(pop, 'notes.txt').click({ button: 'right' })
  await item(pop, 'Show in folder').click()
  await expect.poll(() => app.evaluate(() => globalThis.shownItems)).toEqual([join(folder, 'notes.txt')])
  await app.close()
})
