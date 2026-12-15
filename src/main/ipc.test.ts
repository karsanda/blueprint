import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderArea } from '../shared/api'
import { type Audience, CALLS, callNames, type CallName } from '../shared/channels'
import type { AppearanceRoute, IpcDeps, IpcRoutes, PreferencesRoute } from './ipc'

const touched = vi.hoisted(() => [] as string[])
const channels = vi.hoisted(() => new Map<string, (e: { sender: object }, ...args: unknown[]) => unknown>())

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, f: (e: { sender: object }, ...args: unknown[]) => unknown) =>
      channels.set(channel, f),
    on: (channel: string, f: (e: { sender: object }, ...args: unknown[]) => unknown) =>
      channels.set(channel, f),
  },
  shell: {
    openPath: async () => {
      touched.push('shell.openPath')
      return ''
    },
    showItemInFolder: () => touched.push('shell.showItemInFolder'),
  },
  clipboard: {
    writeText: () => touched.push('clipboard.writeText'),
    readText: () => {
      touched.push('clipboard.readText')
      return ''
    },
  },
}))

const { registerIpc } = await import('./ipc')
const { layoutFile } = await import('./layout/store')

function reach<T>(name: string, value: T): () => T {
  return () => {
    touched.push(name)
    return value
  }
}

let shellZoom = 1
const shellPage = { page: 'shell', getZoomFactor: () => shellZoom }
const folderPage = { page: 'folder' }
const strangerPage = { page: 'stranger' }
const userData = mkdtempSync(join(tmpdir(), 'bp-ipc-'))
const folder = join(userData, 'folder')
const areas: FolderArea[] = []

const deps: IpcDeps = {
  folder: { folder },
  holdsFolder: true,
  manager: {
    foreground: reach('manager.foreground', Promise.resolve(null)),
    write: reach('manager.write', undefined),
    resize: reach('manager.resize', undefined),
  },
  starts: {
    start: reach('starts.start', Promise.resolve({ ok: true, pid: 1 })),
    stop: reach('starts.stop', undefined),
  },
  notifier: { notify: reach('notifier.notify', undefined) },
  review: {
    setView: reach('review.setView', undefined),
    clearOverlap: reach('review.clearOverlap', undefined),
    diff: reach('review.diff', Promise.resolve({ kind: 'none' })),
    fileOf: reach('review.fileOf', '/f/a.txt'),
  },
}
const routes: IpcRoutes = {
  depsFor: (sender) => (Object.is(sender, folderPage) ? deps : undefined),
  isShell: (sender) => Object.is(sender, shellPage),
  state: reach('routes.state', { open: [], shown: null, recent: [], sidebar: true, settings: false }),
  pickFolder: reach('routes.pickFolder', Promise.resolve()),
  show: reach('routes.show', undefined),
  requestClose: reach('routes.requestClose', undefined),
  showFolderOf: reach('routes.showFolderOf', undefined),
  closeFolderOf: reach('routes.closeFolderOf', undefined),
  listensForClose: reach('routes.listensForClose', undefined),
  setStatusOf: reach('routes.setStatusOf', undefined),
  setWaitingOf: reach('routes.setWaitingOf', undefined),
  setArea: (area) => {
    touched.push('routes.setArea')
    areas.push(area)
  },
  setSidebar: reach('routes.setSidebar', undefined),
  openRecent: reach('routes.openRecent', undefined),
  forgetRecent: reach('routes.forgetRecent', undefined),
  runKey: reach('routes.runKey', undefined),
  setSettingsOpen: reach('routes.setSettingsOpen', undefined),
}
const appearance: AppearanceRoute = {
  get: reach('appearance.get', { choice: 'system', theme: 'dark' }),
  set: reach('appearance.set', undefined),
}
const preferences: PreferencesRoute = {
  get: reach('preferences.get', { textSize: 'default', notifications: true, claudeOptions: '' }),
  set: reach('preferences.set', null),
  about: reach(
    'preferences.about',
    Promise.resolve({ version: '1', system: 'Linux', claude: null, log: null }),
  ),
  showLog: reach('preferences.showLog', undefined),
}
registerIpc(routes, userData, appearance, preferences)
afterAll(() => rmSync(userData, { recursive: true, force: true }))
beforeEach(() => {
  touched.length = 0
})

const VALID: Record<CallName, unknown[]> = {
  getFolder: [],
  getFolders: [],
  addFolder: [],
  showFolder: ['id'],
  closeFolder: ['id'],
  setFolderStatus: ['working'],
  setWaiting: [[{ tabId: 'claude-1', since: 1 }]],
  listensForClose: [],
  showThisFolder: [],
  confirmCloseFolder: [],
  setFolderArea: [{ x: 0, y: 0, width: 10, height: 10 }],
  setSidebar: [true],
  openRecent: ['/f'],
  forgetRecent: ['/f'],
  runFolderKey: [{ kind: 'show-folder', index: 2 }],
  setSettingsOpen: [false],
  getAppearance: [],
  setThemeChoice: ['dark'],
  getPreferences: [],
  setPreferences: [{ notifications: false }],
  getAbout: [],
  showLog: [],
  startTerminal: [{ tabId: 'claude-1', kind: 'claude', cols: 80, rows: 24 }],
  stopTerminal: ['claude-1'],
  foregroundProgram: ['shell-1'],
  write: ['shell-1', 'ls\r'],
  resize: ['shell-1', 80, 24],
  writeClipboard: ['text'],
  readClipboard: [],
  notify: ['claude-1', 'Claude'],
  setReviewView: [{ range: 'session', visible: true, tabId: null }],
  clearOverlap: ['claude-1'],
  reviewDiff: ['a.txt'],
  openChange: ['a.txt'],
  showChange: ['a.txt'],
  getLayout: [],
  saveLayout: [{ grid: {} }],
}

const OWN_PAGE: Record<Audience, object> = { shell: shellPage, folder: folderPage, any: folderPage }
const WRONG_PAGES: Record<Audience, object[]> = {
  shell: [folderPage, strangerPage],
  folder: [shellPage, strangerPage],
  any: [strangerPage],
}

async function call(name: CallName, sender: object, args: unknown[]): Promise<unknown> {
  const listener = channels.get(CALLS[name].channel)
  if (!listener) throw new Error(`Nothing listens on ${CALLS[name].channel}`)
  try {
    return await listener({ sender }, ...args)
  } catch {
    return 'refused'
  }
}

function now(sender: object): unknown {
  const e: { sender: object; returnValue?: unknown } = { sender }
  channels.get('appearance:now')?.(e)
  return e.returnValue
}

const names = callNames()
const invokes = names.filter((name) => CALLS[name].kind === 'invoke')
/** Calls that touch only the Folder's own state and layout file. */
const OWN_STATE: CallName[] = ['getFolder', 'getLayout', 'saveLayout']
const reaching = names.filter((name) => !OWN_STATE.includes(name))

describe('registerIpc', () => {
  it.each(reaching)('%s reaches main from its own page', async (name) => {
    expect(await call(name, OWN_PAGE[CALLS[name].audience], VALID[name])).not.toBe('refused')
    expect(touched).not.toEqual([])
  })

  it('reads the Folder and its layout, and saves the layout, from its own page', async () => {
    expect(await call('getFolder', folderPage, [])).toEqual({ folder })
    expect(await call('getLayout', folderPage, [])).toBeNull()
    await call('saveLayout', folderPage, [{ grid: {} }])
    expect(existsSync(layoutFile(userData, folder))).toBe(true)
  })

  it.each(names)('%s does nothing for a call from another page', async (name) => {
    for (const page of WRONG_PAGES[CALLS[name].audience]) await call(name, page, VALID[name])
    expect(touched).toEqual([])
  })

  it.each(names)('%s does nothing with arguments its check does not accept', async (name) => {
    await call(name, OWN_PAGE[CALLS[name].audience], [{}, {}, {}])
    expect(touched).toEqual([])
  })

  it.each(invokes)('%s answers a refused call with an error', async (name) => {
    const [wrong] = WRONG_PAGES[CALLS[name].audience]
    expect(await call(name, wrong ?? strangerPage, VALID[name])).toBe('refused')
    expect(await call(name, OWN_PAGE[CALLS[name].audience], [{}, {}, {}])).toBe('refused')
  })

  it('rounds the Folder area to whole pixels', async () => {
    areas.length = 0
    await call('setFolderArea', shellPage, [{ x: 0.4, y: 1.6, width: 10.5, height: 3 }])
    expect(areas).toEqual([{ x: 0, y: 2, width: 11, height: 3 }])
  })

  it('turns the Folder area into window pixels at a larger text size', async () => {
    areas.length = 0
    shellZoom = 1.5
    await call('setFolderArea', shellPage, [{ x: 200, y: 40, width: 600, height: 400 }])
    shellZoom = 1
    expect(areas).toEqual([{ x: 300, y: 60, width: 900, height: 600 }])
  })

  it('answers the appearance at once to a Blueprint page only', () => {
    expect(now(shellPage)).toEqual({ choice: 'system', theme: 'dark' })
    expect(now(strangerPage)).toBeNull()
  })
})
