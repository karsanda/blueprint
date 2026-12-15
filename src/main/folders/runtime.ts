import { mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { BrowserWindow } from 'electron'
import type { Push } from '../../shared/channels'
import type { IpcDeps } from '../ipc'
import { holdFolder, lockFile, releaseFolder } from '../layout/lock'
import { folderKey } from '../layout/store'
import { log } from '../log'
import { NeedsYouNotifier } from '../notify'
import { keptReviewDir } from '../review/kept'
import { ReviewService } from '../review/service'
import type { HookInput } from '../status/hooks'
import { TerminalManager } from '../terminal/manager'
import { TabStarts } from '../terminal/starts'

export interface RuntimeShared {
  userData: string
  reviewRoot: string
  win: BrowserWindow
  showFolder(id: string): void
  hookSettingsFor(startKey: string): string
  hookUrlFor(startKey: string): string
  notificationsOn(): boolean
  claudeArgs(): string[]
}

export interface FolderRuntime {
  readonly id: string
  readonly folder: string
  readonly deps: IpcDeps
  owns(startKey: string): boolean
  hook(startKey: string, e: HookInput): Promise<void>
  refreshReview(): void
  /** Shows the Folder and gives the keyboard to its tab, as a click on its notification does. */
  focusTab(tabId: string): void
  /** Shows the Folder and opens the palette in its page. */
  openPalette(): void
  dispose(): void
}

export async function openRuntime(folder: string, shared: RuntimeShared, send: Push): Promise<FolderRuntime> {
  const id = folderKey(folder)
  const holdsFolder = holdFolder(shared.userData, folder)
  const lock = lockFile(shared.userData, folder)
  let review: ReviewService | undefined
  try {
    const reviewDir = join(shared.reviewRoot, id)
    mkdirSync(reviewDir, { recursive: true })
    review = new ReviewService(
      reviewDir,
      (state) => send('onReviewUpdate', state),
      (overlaps) => send('onOverlaps', overlaps),
    )
    await review.setFolder(folder, holdsFolder ? keptReviewDir(shared.userData, folder) : undefined)
  } catch (err) {
    review?.close()
    if (holdsFolder) releaseFolder(lock, process.pid)
    throw err
  }
  const manager = new TerminalManager(
    {
      data: (tabId, data) => send('onData', tabId, data),
      exit: (tabId, exit) => send('onExit', tabId, exit),
    },
    folder,
  )
  log('info', `${folder}: opened`)
  const focusTab = (tabId: string): void => {
    // Show the Folder first, so its page is the one that takes the keyboard.
    shared.showFolder(id)
    send('onFocusTab', tabId)
  }
  const notifier = new NeedsYouNotifier(
    shared.win,
    () => basename(folder),
    focusTab,
    () => shared.notificationsOn(),
  )
  const starts = new TabStarts({
    folder,
    holdsFolder,
    manager,
    review,
    notifier,
    sendSignal: (tabId, signal) => send('onStatusSignal', tabId, signal),
    sendConversation: (tabId, conversation) => send('onConversation', tabId, conversation),
    hookSettingsFor: (startKey) => shared.hookSettingsFor(startKey),
    hookUrlFor: (startKey) => shared.hookUrlFor(startKey),
    claudeArgs: () => shared.claudeArgs(),
  })
  const deps: IpcDeps = { folder: { folder }, holdsFolder, manager, starts, review, notifier }
  let disposed = false
  return {
    id,
    folder,
    deps,
    owns: (startKey) => starts.owns(startKey),
    hook: (startKey, e) => starts.hook(startKey, e),
    refreshReview(): void {
      void review.refresh()
    },
    focusTab,
    openPalette(): void {
      shared.showFolder(id)
      send('onPalette')
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      log('info', `${folder}: closed`)
      manager.close()
      starts.close()
      review.close()
      notifier.forgetAll()
      if (holdsFolder) releaseFolder(lock, process.pid)
    },
  }
}
