import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  Appearance,
  BlueprintApi,
  ExitInfo,
  FolderArea,
  FoldersState,
  FolderState,
  Overlap,
  SavedConversation,
  ReviewState,
  StartRequest,
  StartResult,
  StatusSignal,
} from '../shared/api'
import { isAppearance } from '../shared/theme'

/** Subscribes to a main-to-renderer channel whose first argument is a tab id. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- T names the channel's payload at each call site
function onTab<T>(channel: string, tabId: string, cb: (value: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, id: string, value: T): void => {
    if (id === tabId) cb(value)
  }
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.off(channel, listener)
  }
}

/** The appearance main gives this page now, or null for a page it does not answer. */
function appearanceNow(): Appearance | null {
  const answer: unknown = ipcRenderer.sendSync('appearance:now')
  return isAppearance(answer) ? answer : null
}

const api: BlueprintApi = {
  e2e: process.env['BLUEPRINT_E2E'] === '1',
  platform: process.platform,
  // Read before the page draws: an answer that came later would show it in Blueprint's colours first.
  appearance: appearanceNow(),
  getFolder: (): Promise<FolderState> => ipcRenderer.invoke('folder:get'),
  getFolders: (): Promise<FoldersState> => ipcRenderer.invoke('folders:get'),
  onFolders: (cb) => {
    const listener = (_e: IpcRendererEvent, state: FoldersState): void => cb(state)
    ipcRenderer.on('folders:update', listener)
    return () => {
      ipcRenderer.off('folders:update', listener)
    }
  },
  addFolder: (): Promise<void> => ipcRenderer.invoke('folders:add'),
  showFolder: (id) => ipcRenderer.send('folders:show', id),
  closeFolder: (id) => ipcRenderer.send('folders:close', id),
  setFolderStatus: (status) => ipcRenderer.send('folder:status', status),
  onCloseFolderRequest: (cb) => {
    const listener = (): void => cb()
    ipcRenderer.on('folder:close-request', listener)
    ipcRenderer.send('folder:close-ready')
    return () => {
      ipcRenderer.off('folder:close-request', listener)
    }
  },
  showThisFolder: () => ipcRenderer.send('folder:show'),
  confirmCloseFolder: () => ipcRenderer.send('folder:close-confirmed'),
  setFolderArea: (area: FolderArea) => ipcRenderer.send('folders:area', area),
  setSidebar: (shown) => ipcRenderer.send('folders:sidebar', shown),
  openRecent: (folder) => ipcRenderer.send('folders:open-recent', folder),
  forgetRecent: (folder) => ipcRenderer.send('folders:forget-recent', folder),
  runFolderKey: (action) => ipcRenderer.send('folders:key', action),
  setSettingsOpen: (open) => ipcRenderer.send('folders:settings', open),
  getAppearance: (): Promise<Appearance> => ipcRenderer.invoke('appearance:get'),
  onAppearance: (cb) => {
    const listener = (_e: IpcRendererEvent, appearance: Appearance): void => cb(appearance)
    ipcRenderer.on('appearance:update', listener)
    return () => {
      ipcRenderer.off('appearance:update', listener)
    }
  },
  setThemeChoice: (choice) => ipcRenderer.send('appearance:set', choice),
  startTerminal: (req: StartRequest): Promise<StartResult> => ipcRenderer.invoke('terminal:start', req),
  stopTerminal: (tabId) => ipcRenderer.send('terminal:stop', tabId),
  foregroundProgram: (tabId): Promise<string | null> => ipcRenderer.invoke('terminal:foreground', tabId),
  write: (tabId, data) => ipcRenderer.send('terminal:write', tabId, data),
  resize: (tabId, cols, rows) => ipcRenderer.send('terminal:resize', tabId, cols, rows),
  onData: (tabId, cb) => onTab<string>('terminal:data', tabId, cb),
  onExit: (tabId, cb) => onTab<ExitInfo>('terminal:exit', tabId, cb),
  onStatusSignal: (cb) => {
    const listener = (_e: IpcRendererEvent, tabId: string, signal: StatusSignal): void => cb(tabId, signal)
    ipcRenderer.on('status:signal', listener)
    return () => {
      ipcRenderer.off('status:signal', listener)
    }
  },
  writeClipboard: (text) => ipcRenderer.send('clipboard:write', text),
  readClipboard: (): Promise<string> => ipcRenderer.invoke('clipboard:read'),
  notify: (tabId, tabTitle) => ipcRenderer.send('status:notify', tabId, tabTitle),
  onFocusTab: (cb) => {
    const listener = (_e: IpcRendererEvent, tabId: string): void => cb(tabId)
    ipcRenderer.on('status:focus', listener)
    return () => {
      ipcRenderer.off('status:focus', listener)
    }
  },
  onReviewUpdate: (cb) => {
    const listener = (_e: IpcRendererEvent, state: ReviewState): void => cb(state)
    ipcRenderer.on('review:update', listener)
    return () => {
      ipcRenderer.off('review:update', listener)
    }
  },
  onOverlaps: (cb) => {
    const listener = (_e: IpcRendererEvent, overlaps: Overlap[]): void => cb(overlaps)
    ipcRenderer.on('review:overlaps', listener)
    return () => {
      ipcRenderer.off('review:overlaps', listener)
    }
  },
  onConversation: (cb) => {
    const listener = (_e: IpcRendererEvent, tabId: string, conversation: SavedConversation | null): void =>
      cb(tabId, conversation)
    ipcRenderer.on('claude:conversation', listener)
    return () => {
      ipcRenderer.off('claude:conversation', listener)
    }
  },
  setReviewView: (view) => ipcRenderer.send('review:view', view),
  clearOverlap: (tabId) => ipcRenderer.send('review:clear-overlap', tabId),
  reviewDiff: (path) => ipcRenderer.invoke('review:diff', path),
  getLayout: (): Promise<unknown> => ipcRenderer.invoke('layout:get'),
  saveLayout: (layout) => ipcRenderer.send('layout:save', layout),
}

contextBridge.exposeInMainWorld('blueprint', api)
