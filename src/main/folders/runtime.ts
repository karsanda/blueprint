import { mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { BrowserWindow } from 'electron'
import type { IpcDeps } from '../ipc'
import { holdFolder, lockFile, releaseFolder } from '../layout/lock'
import { folderKey } from '../layout/store'
import { NeedsYouNotifier } from '../notify'
import { keptReviewDir } from '../review/kept'
import { ReviewService } from '../review/service'
import { StatusRelay } from '../status/relay'
import { TerminalManager } from '../terminal/manager'

/** What belongs to the whole window and run, and is lent to each Folder's runtime. */
export interface RuntimeShared {
  userData: string
  /** The run's review dir. Each Folder's review store goes in `<reviewRoot>/<folderKey>`. */
  reviewRoot: string
  /** The window the notifier brings forward. */
  win: BrowserWindow
  /** Shows an open Folder, as a click on its notification does before focusing its session. */
  showFolder(id: string): void
  hookSettingsFor(startKey: string): string
  hookUrlFor(startKey: string): string
}

/** Everything one open Folder owns: its lock, terminals, status relay, review and notifier. */
export interface FolderRuntime {
  /** `folderKey(folder)`. */
  readonly id: string
  readonly folder: string
  readonly deps: IpcDeps
  /** Ends the Folder's terminals, relay, review and notifications, and releases its lock if it holds it. */
  dispose(): void
}

/** `send` reaches this Folder's page only. */
export async function openRuntime(
  folder: string,
  shared: RuntimeShared,
  send: (channel: string, ...args: unknown[]) => void,
): Promise<FolderRuntime> {
  const id = folderKey(folder)
  // Another Blueprint that opened the Folder first keeps its conversations, its review and its layout file.
  const holdsFolder = holdFolder(shared.userData, folder)
  const lock = lockFile(shared.userData, folder)
  const relay = new StatusRelay(
    (tabId, signal) => send('status:signal', tabId, signal),
    undefined,
    (tabId, conversation) => send('claude:conversation', tabId, conversation),
  )
  let review: ReviewService | undefined
  try {
    const reviewDir = join(shared.reviewRoot, id)
    mkdirSync(reviewDir, { recursive: true })
    review = new ReviewService(
      reviewDir,
      (state) => send('review:update', state),
      (overlaps) => send('review:overlaps', overlaps),
    )
    // Waits only for the review store to open, at most 8 seconds. The first snapshot runs in the background,
    // so a slow Git does not hold back the window.
    await review.setFolder(folder, holdsFolder ? keptReviewDir(shared.userData, folder) : undefined)
  } catch (err) {
    review?.close()
    relay.close()
    if (holdsFolder) releaseFolder(lock, process.pid)
    throw err
  }
  const manager = new TerminalManager({
    data: (tabId, data) => send('terminal:data', tabId, data),
    exit: (tabId, exit) => send('terminal:exit', tabId, exit),
  })
  const deps: IpcDeps = {
    folder: { folder },
    holdsFolder,
    manager,
    relay,
    sendConversation: (tabId, conversation) => send('claude:conversation', tabId, conversation),
    review,
    notifier: new NeedsYouNotifier(
      shared.win,
      () => basename(folder),
      (tabId) => {
        // Show the Folder first, so its page is the one that takes the keyboard.
        shared.showFolder(id)
        send('status:focus', tabId)
      },
    ),
    hookSettingsFor: (startKey) => shared.hookSettingsFor(startKey),
    hookUrlFor: (startKey) => shared.hookUrlFor(startKey),
  }
  let disposed = false
  return {
    id,
    folder,
    deps,
    dispose(): void {
      if (disposed) return
      disposed = true
      manager.close()
      relay.close()
      review.close()
      deps.notifier.forgetAll()
      if (holdsFolder) releaseFolder(lock, process.pid)
    },
  }
}
