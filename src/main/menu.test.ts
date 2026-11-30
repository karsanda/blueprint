import type { MenuItemConstructorOptions } from 'electron'
import { expect, test } from 'vitest'
import { macMenuTemplate } from './menu'

/** A menu's items as their roles, `-` for a separator. */
const roles = (submenu: MenuItemConstructorOptions['submenu']) =>
  (Array.isArray(submenu) ? submenu : []).map((i) => i.role ?? (i.type === 'separator' ? '-' : i.label))

/** What File › Open Folder… does. */
const openFolder = (): void => undefined

test('the macOS menu is Blueprint, File, Edit and Window, all by role but Open Folder…', () => {
  const menu = macMenuTemplate(openFolder)
  expect(menu.map((m) => m.label ?? m.role)).toEqual(['Blueprint', 'File', 'Edit', 'Window'])
  const [blueprint, file, edit, win] = menu.map((m) => m.submenu)
  expect(roles(blueprint)).toEqual(['about', '-', 'hide', 'hideOthers', 'unhide', '-', 'quit'])
  const open = Array.isArray(file) ? file[0] : undefined
  expect([open?.label, open?.accelerator]).toEqual(['Open Folder…', 'CmdOrCtrl+O'])
  expect(open?.click).toBe(openFolder)
  expect(roles(edit)).toEqual(['undo', 'redo', '-', 'cut', 'copy', 'paste', 'selectAll'])
  expect(roles(win)).toEqual(['minimize', 'zoom', '-', 'front'])
  const all = menu.flatMap((m) => roles(m.submenu))
  for (const taken of ['reload', 'forceReload', 'toggleDevTools', 'close']) expect(all).not.toContain(taken)
})
