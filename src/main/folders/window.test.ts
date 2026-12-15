import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoldersPatch } from './state'

const fakes = vi.hoisted(() => {
  type Handler = { f: (...args: unknown[]) => void; once: boolean }
  const contents = () => {
    const handlers = new Map<string, Handler[]>()
    let destroyed = false
    const add = (event: string, f: Handler['f'], once: boolean) => {
      handlers.set(event, [...(handlers.get(event) ?? []), { f, once }])
      return page
    }
    const page = {
      on: (event: string, f: Handler['f']) => add(event, f, false),
      once: (event: string, f: Handler['f']) => add(event, f, true),
      isDestroyed: () => destroyed,
      isCrashed: () => false,
      close: () => undefined,
      send: () => undefined,
      emit: (event: string, ...args: unknown[]) => {
        for (const h of handlers.get(event) ?? []) h.f(...args)
      },
      focus: () => undefined,
      loadURL: () => Promise.resolve(),
      destroy: () => {
        destroyed = true
        const list = handlers.get('destroyed') ?? []
        handlers.set(
          'destroyed',
          list.filter((h) => !h.once),
        )
        for (const h of list) h.f()
      },
    }
    return page
  }
  return {
    contents,
    views: [] as { webContents: ReturnType<typeof contents> }[],
    failing: new Set<string>(),
    hooks: [] as [string, string][],
    refreshed: [] as string[],
    focused: [] as [string, string][],
    palettes: [] as string[],
  }
})

vi.mock('electron', () => {
  class BrowserWindow {
    readonly webContents = {}
    readonly contentView = { addChildView: (): void => undefined, removeChildView: (): void => undefined }
    on(): void {}
    setTitle(): void {}
    isDestroyed(): boolean {
      return false
    }
    isFocused(): boolean {
      return false
    }
  }
  class WebContentsView {
    webContents = fakes.contents()
    constructor() {
      fakes.views.push(this)
    }
    setBackgroundColor(): void {}
    setBounds(): void {}
    setVisible(): void {}
  }
  return {
    app: { isPackaged: true },
    BrowserWindow,
    dialog: { showErrorBox: vi.fn<() => void>() },
    WebContentsView,
  }
})
vi.mock('../guard', () => ({ guardFolderPage: vi.fn<() => void>() }))
vi.mock('../send', () => ({ sendTo: vi.fn<() => void>() }))
vi.mock('./runtime', () => ({
  openRuntime: vi.fn<(folder: string) => Promise<unknown>>((folder) =>
    fakes.failing.has(folder)
      ? Promise.reject(new Error(`${folder} cannot open`))
      : Promise.resolve({
          folder,
          dispose: vi.fn<() => void>(),
          owns: (startKey: string) => startKey === `key:${folder}`,
          hook: (startKey: string) => {
            fakes.hooks.push([folder, startKey])
            return Promise.resolve()
          },
          refreshReview: () => {
            fakes.refreshed.push(folder)
          },
          focusTab: (tabId: string) => {
            fakes.focused.push([folder, tabId])
          },
          openPalette: () => {
            fakes.palettes.push(folder)
          },
        }),
  ),
}))

const { BrowserWindow } = await import('electron')
const { folderKey } = await import('../layout/store')
const { openRuntime } = await import('./runtime')
const { sendTo } = await import('../send')
const { FolderWindow } = await import('./window')
type FolderWindowOptions = NonNullable<ConstructorParameters<typeof FolderWindow>[3]>

function folderWindow(options?: FolderWindowOptions): InstanceType<typeof FolderWindow> {
  const win = new BrowserWindow()
  const shared = {
    userData: '/u',
    reviewRoot: '/r',
    win,
    showFolder: () => {},
    hookSettingsFor: () => '',
    hookUrlFor: () => '',
    notificationsOn: () => true,
    claudeArgs: () => [],
  }
  return new FolderWindow(win, shared, (file) => `blueprint://app/${file}`, options)
}

function remembering(saved?: FolderWindowOptions['saved']): {
  folders: InstanceType<typeof FolderWindow>
  file: () => FoldersPatch
  writes: FoldersPatch[]
} {
  let file: FoldersPatch = {}
  const writes: FoldersPatch[] = []
  const folders = folderWindow({
    saved,
    remember: (patch) => {
      writes.push(patch)
      file = { ...file, ...patch }
    },
  })
  return { folders, file: () => file, writes }
}

async function closeOpen(folders: InstanceType<typeof FolderWindow>, folder: string): Promise<void> {
  const host = folders.hosts.find(folderKey(folder))
  if (!host) throw new Error(`${folder} is not open`)
  const closed = folders.close(host.id)
  fakes.views.find((v) => Object.is(v, host.view))?.webContents.destroy()
  await closed
}

beforeEach(() => {
  vi.mocked(openRuntime).mockClear()
  fakes.views.length = 0
  fakes.failing.clear()
  fakes.palettes.length = 0
  fakes.hooks.length = 0
  fakes.refreshed.length = 0
  fakes.focused.length = 0
})

describe('FolderWindow', () => {
  it('opens no Folder once the window began closing', async () => {
    const folders = folderWindow()
    void folders.closeAll()
    await folders.add('/a')
    expect(openRuntime).not.toHaveBeenCalled()
  })

  it('opens no Folder added again while it closed, when the window began closing meanwhile', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    expect(openRuntime).toHaveBeenCalledTimes(1)
    const page = fakes.views[0]?.webContents
    if (!page) throw new Error('No Folder view')
    const closed = folders.close(folderKey('/a'))
    // The add waits for the close; then Blueprint quits, before the close is done.
    const again = folders.add('/a')
    const all = folders.closeAll()
    page.destroy()
    await Promise.all([closed, again, all])
    // A Folder opened now would take its lock as Blueprint quits, and keep it.
    expect(openRuntime).toHaveBeenCalledTimes(1)
  })

  it("puts a Folder page's status in the state, and tells the shell page once per change", async () => {
    const folders = folderWindow()
    await folders.add('/a')
    const page = folders.hosts.entries[0]?.view.webContents
    if (!page) throw new Error('No Folder view')
    vi.mocked(sendTo).mockClear()
    folders.setStatusOf(page, 'working')
    folders.setStatusOf(page, 'working')
    expect(folders.state().open[0]?.status).toBe('working')
    expect(vi.mocked(sendTo)).toHaveBeenCalledTimes(1)
  })

  it('forgets the status of a Folder page that crashed', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    const page = folders.hosts.entries[0]?.view.webContents
    if (!page) throw new Error('No Folder view')
    folders.setStatusOf(page, 'needs-you')
    expect(folders.state().open[0]?.status).toBe('needs-you')
    fakes.views[0]?.webContents.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(folders.state().open[0]?.status).toBeNull()
  })

  it('forgets the status on a failed main-frame load, but not on a cancelled one', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    const page = folders.hosts.entries[0]?.view.webContents
    if (!page) throw new Error('No Folder view')
    folders.setStatusOf(page, 'working')
    fakes.views[0]?.webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'file:///x', true)
    expect(folders.state().open[0]?.status).toBe('working')
    fakes.views[0]?.webContents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'file:///x', true)
    expect(folders.state().open[0]?.status).toBeNull()
  })

  it('goes to the session that waited longest, then the next, across Folders', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    await folders.add('/b')
    const [a, b] = folders.hosts.entries.map((h) => h.view.webContents)
    if (!a || !b) throw new Error('No Folder views')
    folders.setWaitingOf(a, [{ tabId: 'claude-2', since: 200 }])
    folders.setWaitingOf(b, [{ tabId: 'claude-1', since: 100 }])
    folders.runKey({ kind: 'next-needs-you', from: 'shell-1' }, b)
    folders.runKey({ kind: 'next-needs-you', from: 'claude-1' }, b)
    folders.runKey({ kind: 'next-needs-you', from: null }, new BrowserWindow().webContents)
    expect(fakes.focused).toEqual([
      ['/b', 'claude-1'],
      ['/a', 'claude-2'],
      ['/b', 'claude-1'],
    ])
  })

  it('forgets the waiting sessions of a Folder page that crashed', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    const page = folders.hosts.entries[0]?.view.webContents
    if (!page) throw new Error('No Folder view')
    folders.setWaitingOf(page, [{ tabId: 'claude-1', since: 100 }])
    fakes.views[0]?.webContents.emit('render-process-gone', {}, { reason: 'crashed' })
    folders.runKey({ kind: 'next-needs-you', from: null }, page)
    expect(fakes.focused).toEqual([])
  })

  it('opens the palette in the shown Folder, for a key from the shell page', async () => {
    const folders = folderWindow()
    folders.runKey({ kind: 'palette' }, new BrowserWindow().webContents)
    await folders.add('/a')
    await folders.add('/b')
    folders.runKey({ kind: 'palette' }, new BrowserWindow().webContents)
    expect(fakes.palettes).toEqual(['/b'])
  })

  it('ignores a status from a page that is no Folder page', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    folders.setStatusOf(new BrowserWindow().webContents, 'needs-you')
    expect(folders.state().open.map((e) => e.status)).toEqual([null])
  })

  it('remembers the open Folders and the shown one, and puts a closed Folder first in the recent Folders', async () => {
    const { folders, file } = remembering({ version: 1, recent: ['/b', '/old'] })
    await folders.add('/a')
    await folders.add('/b')
    expect(file()).toMatchObject({ open: ['/a', '/b'], shown: '/b', recent: ['/old'] })
    folders.show(folderKey('/a'))
    expect(file().shown).toBe('/a')
    await closeOpen(folders, '/a')
    expect(file()).toMatchObject({ open: ['/b'], shown: '/b', recent: ['/a', '/old'] })
  })

  it('keeps the open Folders when the window closes', async () => {
    const { folders, file } = remembering()
    await folders.add('/a')
    await folders.add('/b')
    const all = folders.closeAll()
    for (const v of fakes.views) v.webContents.destroy()
    await all
    expect(file()).toMatchObject({ open: ['/a', '/b'], shown: '/b' })
  })

  it('lists only the recent Folders that still exist, and opens or forgets only a listed one', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'folder-window-'))
    try {
      const gone = join(dir, 'gone')
      const { folders, file } = remembering({ version: 1, recent: [dir, gone] })
      expect(folders.state().recent.map((r) => r.folder)).toEqual([dir])
      folders.openRecent('/not/listed')
      expect(openRuntime).not.toHaveBeenCalled()
      folders.openRecent(gone)
      expect(openRuntime).not.toHaveBeenCalled()
      expect(file().recent).toEqual([dir])
      folders.openRecent(dir)
      await vi.waitFor(() => expect(folders.state().open.map((e) => e.folder)).toEqual([dir]))
      expect(folders.state().recent).toEqual([])
      expect(file().recent).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('takes a Folder out of the recent Folders', () => {
    const { folders, file } = remembering({ version: 1, recent: ['/a', '/b'] })
    folders.forgetRecent('/a')
    expect(file().recent).toEqual(['/b'])
  })

  it('hides and shows the sidebar, by key too, and remembers it', () => {
    const { folders, file } = remembering({ version: 1, sidebar: false })
    expect(folders.state().sidebar).toBe(false)
    folders.runKey({ kind: 'toggle-sidebar' }, new BrowserWindow().webContents)
    expect(folders.state().sidebar).toBe(true)
    expect(file().sidebar).toBe(true)
    folders.setSidebar(false)
    expect(file().sidebar).toBe(false)
  })

  it('shows the open Folder a number key names, and nothing for a number with no Folder', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    await folders.add('/b')
    folders.runKey({ kind: 'show-folder', index: 0 }, new BrowserWindow().webContents)
    expect(folders.state().shown).toBe(folderKey('/a'))
    folders.runKey({ kind: 'show-folder', index: 5 }, new BrowserWindow().webContents)
    expect(folders.state().shown).toBe(folderKey('/a'))
  })

  it('writes no open Folders while the window closes, whatever shows meanwhile', async () => {
    const { folders, file } = remembering()
    await folders.add('/a')
    await folders.add('/b')
    const all = folders.closeAll()
    fakes.views[0]?.webContents.destroy()
    // A notification click shows a Folder while the other one's page still closes.
    folders.show(folderKey('/b'))
    fakes.views[1]?.webContents.destroy()
    await all
    expect(file()).toMatchObject({ open: ['/a', '/b'], shown: '/b' })
  })

  it('counts a Folder closed from the start of its close, even when Blueprint quits before it ends', async () => {
    const { folders, file } = remembering()
    await folders.add('/a')
    await folders.add('/b')
    const closed = folders.close(folderKey('/a'))
    const all = folders.closeAll()
    for (const v of fakes.views) v.webContents.destroy()
    await Promise.all([closed, all])
    expect(file()).toMatchObject({ open: ['/b'], shown: '/b', recent: ['/a'] })
  })

  it('restores the saved Folders, writes them once, and puts one that fails to open in the recent Folders', async () => {
    const { folders, file, writes } = remembering()
    fakes.failing.add('/b')
    await folders.restore(['/a', '/b', '/c'], '/a')
    // One write, at the end: a failed open or a quit halfway must drop none still to come.
    expect(writes.filter((w) => w.open !== undefined)).toHaveLength(1)
    expect(file()).toMatchObject({ open: ['/a', '/c'], shown: '/a', recent: ['/b'] })
  })

  it('closes Settings when a Folder opens or shows, since the Developer wants to see it', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    folders.setSettingsOpen(true)
    expect(folders.state().settings).toBe(true)
    await folders.add('/b')
    expect(folders.state().settings).toBe(false)
    folders.setSettingsOpen(true)
    folders.show(folderKey('/a'))
    expect(folders.state().settings).toBe(false)
  })

  it("gives a hook to the open Folder whose tab's start made its key, and drops one no Folder owns", async () => {
    const folders = folderWindow()
    await folders.add('/a')
    await folders.add('/b')
    await folders.hook('key:/a', { hook_event_name: 'Stop', session_id: 's' })
    await folders.hook('key:/gone', { hook_event_name: 'Stop', session_id: 's' })
    expect(fakes.hooks).toEqual([['/a', 'key:/a']])
  })

  it('refreshes the review of the shown Folder only', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    await folders.add('/b')
    fakes.refreshed.length = 0
    folders.refreshShownReview()
    expect(fakes.refreshed).toEqual(['/b'])
  })
})
