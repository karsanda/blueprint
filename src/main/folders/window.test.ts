import { beforeEach, describe, expect, it, vi } from 'vitest'

/** A Folder page's contents, as far as FolderWindow uses them: the test destroys it when it likes. */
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
      /** As Chromium does: runs the handlers the code put on the event. */
      emit: (event: string, ...args: unknown[]) => {
        for (const h of handlers.get(event) ?? []) h.f(...args)
      },
      focus: () => undefined,
      loadURL: () => Promise.resolve(),
      /** As Chromium does once the page has closed. */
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
  return { contents, views: [] as { webContents: ReturnType<typeof contents> }[] }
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
    Promise.resolve({
      folder,
      dispose: vi.fn<() => void>(),
      deps: { review: { refresh: () => Promise.resolve() }, relay: { owns: () => false } },
    }),
  ),
}))

const { BrowserWindow } = await import('electron')
const { folderKey } = await import('../layout/store')
const { openRuntime } = await import('./runtime')
const { sendTo } = await import('../send')
const { FolderWindow } = await import('./window')

function folderWindow(): InstanceType<typeof FolderWindow> {
  const win = new BrowserWindow()
  const shared = {
    userData: '/u',
    reviewRoot: '/r',
    win,
    showFolder: () => {},
    hookSettingsFor: () => '',
    hookUrlFor: () => '',
  }
  return new FolderWindow(win, shared, (file) => `blueprint://app/${file}`)
}

beforeEach(() => {
  vi.mocked(openRuntime).mockClear()
  fakes.views.length = 0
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

  it('ignores a status from a page that is no Folder page', async () => {
    const folders = folderWindow()
    await folders.add('/a')
    folders.setStatusOf(new BrowserWindow().webContents, 'needs-you')
    expect(folders.state().open.map((e) => e.status)).toEqual([null])
  })
})
