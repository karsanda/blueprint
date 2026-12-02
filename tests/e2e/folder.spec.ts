import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { folderPage, launch } from './launch'

test('shows the Folder given on the command line', async () => {
  const { app, shell, folder } = await launch()
  await expect(shell.getByRole('banner')).toContainText(folder)
  await app.close()
})

test('given no Folder on the command line, when Blueprint starts, then the start screen offers Open Folder', async () => {
  const { app, shell } = await launch({ folder: null })
  const dir = mkdtempSync(join(tmpdir(), 'blueprint-picked-'))
  await app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
  }, dir)
  await shell.getByRole('button', { name: 'Open Folder' }).click()
  await expect(shell.getByRole('banner')).toContainText(dir)
  await folderPage(app, dir)
  await app.close()
})

test('given a path that is not a folder, when Blueprint starts with it, then the start screen names that path', async () => {
  const { app, shell } = await launch({ folder: '/nonexistent/x' })
  await expect(shell.getByText('Not a folder: /nonexistent/x')).toBeVisible()
  await expect(shell.getByRole('button', { name: 'Open Folder' })).toBeVisible()
  await app.close()
})
