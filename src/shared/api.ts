/** The Folder Blueprint is open on, or why there is none. */
export interface FolderState {
  folder: string | null
  problem?: string
}

/** An open Folder, by its `folderKey`, with the sidebar's name for it (see `folderLabel`). */
export interface FolderEntry {
  id: string
  folder: string
  name: string
  parent: string
  /** The most urgent status of the Folder's Claude sessions; `null` when none runs. */
  status: ClaudeStatus | null
}

/** A Folder that was open before and is not open now, with the sidebar's name for it. */
export interface RecentFolder {
  folder: string
  name: string
  parent: string
}

/**
 * The window's open Folders in the order they were added, the shown one, the recent Folders that still
 * exist, whether the sidebar shows, and why a Folder argument did not open.
 */
export interface FoldersState {
  open: FolderEntry[]
  shown: string | null
  /** The one closed last first. */
  recent: RecentFolder[]
  sidebar: boolean
  /** Whether Settings show in place of the shown Folder or the start screen. */
  settings: boolean
  problem?: string
}

/** A colour theme Blueprint draws in. */
export type Theme = 'blueprint' | 'light' | 'dark'
/** The Developer's choice of colour theme: a theme, or `system` to match the desktop's light or dark look. */
export type ThemeChoice = Theme | 'system'
/** The Developer's theme choice, and the theme it draws in now. */
export interface Appearance {
  choice: ThemeChoice
  theme: Theme
}

/** What a Folder key asks the window to do: Ctrl+Shift+O, Ctrl+Shift+B, Ctrl+Shift+1 to 9. */
export type FolderKeyAction =
  | { kind: 'add-folder' }
  | { kind: 'toggle-sidebar' }
  /** From 0, the first open Folder. */
  | { kind: 'show-folder'; index: number }

/** Where the shell page leaves room for the shown Folder, in the window's content coordinates. */
export interface FolderArea {
  x: number
  y: number
  width: number
  height: number
}

export type TerminalKind = 'claude' | 'shell'

/** Why a terminal could not start, in words for the Developer. */
export type StartFailure =
  | { reason: 'not-installed'; message: string; fix: string }
  | { reason: 'spawn-failed'; message: string }

/** The conversation a Claude tab continues: Claude Code's session id and its transcript file. */
export interface SavedConversation {
  sessionId: string
  transcript: string
}

export interface StartRequest {
  tabId: string
  kind: TerminalKind
  cols: number
  rows: number
  /** The tab's saved conversation, on its first start in a run only; main checks it. */
  resume?: SavedConversation
}

export type StartResult =
  | {
      ok: true
      pid: number
      /** Present only when the request had `resume`. */
      resumed?: boolean
      /** True when the conversation was not resumed because another Blueprint holds the Folder. */
      heldElsewhere?: boolean
      /** For Claude: why Claude Code's settings keep Blueprint's hooks from running, when they do. */
      hooksBlocked?: string
    }
  | { ok: false; failure: StartFailure }

/** How a terminal's program ended. `signal` is present only when a signal ended it. */
export interface ExitInfo {
  exitCode: number
  signal?: number
}

export type ClaudeStatus = 'idle' | 'working' | 'needs-you'

/** What Blueprint learned about a Claude session. The renderer folds it into a ClaudeStatus. */
export type StatusSignal =
  | { kind: 'prompt' } // UserPromptSubmit
  | { kind: 'asks' } // PermissionRequest, or Notification permission_prompt / elicitation_dialog
  | { kind: 'tool-done' } // PostToolUse
  | { kind: 'stop' } // Stop
  | { kind: 'interrupted' } // the transcript gained an interrupt line
  | { kind: 'typed' } // the Developer typed a key in the pane (renderer only)

/** A Folder's window: the normal bounds, and whether it was maximized. */
export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

export type ReviewRange = 'turn' | 'session'
/** The Changes pane's range, and whether the Developer can see the pane. */
export interface ReviewView {
  range: ReviewRange
  visible: boolean
  /** The Claude tab the Changes pane shows. */
  tabId: string | null
}
/** A Change as the review lists it. The path is relative to the Folder, with `/`. Counts are 0 for a binary file. */
export interface Change {
  path: string
  /** Git's id of the file's content: the new content, or the removed content for a deleted file. */
  id: string
  kind: 'added' | 'modified' | 'deleted'
  added: number
  removed: number
  binary: boolean
  /** Tab ids of the Claude sessions that made it, in the order they first touched it. Empty: changed outside Claude. */
  by: string[]
}
/** Two or more open sessions touched the same paths. */
export interface Overlap {
  tabId: string
  /** Tab ids. */
  others: string[]
  paths: string[]
}
export type ReviewState =
  | { kind: 'no-git'; message: string }
  | { kind: 'waiting'; message: string }
  /** `note` says why the list may be short, as when Claude went on before its base was read. */
  | { kind: 'changes'; range: ReviewRange; changes: Change[]; note?: string }
export type FileDiff =
  | { kind: 'text'; patch: string; byClaude: boolean }
  | { kind: 'binary' }
  | { kind: 'none' }

/** The API the preload script exposes to the renderer as `window.blueprint`. */
export interface BlueprintApi {
  /** True when e2e tests run the app (BLUEPRINT_E2E=1). */
  e2e: boolean
  /** The operating system Blueprint runs on, as Node names it (`linux`, `darwin`). */
  platform: string
  /** The theme choice and theme when the page loaded, so it draws in its theme from the first paint. */
  appearance: Appearance | null
  /** The Folder of the page that asks; only a Folder page gets an answer. */
  getFolder(): Promise<FolderState>
  /** The shell page's: the open Folders and the shown one. */
  getFolders(): Promise<FoldersState>
  /** The shell page's: every change to the open Folders. */
  onFolders(cb: (state: FoldersState) => void): () => void
  /** The shell page's: the folder picker, then the picked Folder opens and shows. */
  addFolder(): Promise<void>
  /** The shell page's: shows an open Folder, by its id. */
  showFolder(id: string): void
  /** The shell page's: closes an open Folder, by its id; one where something works asks on its own page first. */
  closeFolder(id: string): void
  /** The Folder page's: tells the window the most urgent status of its Claude sessions, `null` when none runs. */
  setFolderStatus(status: ClaudeStatus | null): void
  /**
   * The Folder page's: calls `cb` when the shell asks to close this Folder. Subscribing tells main the page
   * answers; until then, closing the Folder does not ask. Unsubscribing does not tell main, so a page keeps
   * one subscription for as long as it lives.
   */
  onCloseFolderRequest(cb: () => void): () => void
  /** The Folder page's: shows this Folder, so its close question is seen. */
  showThisFolder(): void
  /** The Folder page's: the Developer confirmed, or nothing works, so this Folder closes. */
  confirmCloseFolder(): void
  /** The shell page's: where the Folder pages go. */
  setFolderArea(area: FolderArea): void
  /** The shell page's: shows or hides the sidebar, which Blueprint remembers. */
  setSidebar(shown: boolean): void
  /** The shell page's: opens a recent Folder, by its path. */
  openRecent(folder: string): void
  /** The shell page's: takes a Folder out of the recent Folders, by its path. */
  forgetRecent(folder: string): void
  /** The shell page's or a Folder page's: carries out a Folder key. */
  runFolderKey(action: FolderKeyAction): void
  /** The shell page's: shows or closes Settings in place of the shown Folder. */
  setSettingsOpen(open: boolean): void
  /** Any Blueprint page's: the theme choice, and the theme it draws in now. */
  getAppearance(): Promise<Appearance>
  /** Any Blueprint page's: every change of the theme choice or of the theme it draws in. */
  onAppearance(cb: (appearance: Appearance) => void): () => void
  /** The shell page's: picks a colour theme, which Blueprint remembers. */
  setThemeChoice(choice: ThemeChoice): void
  startTerminal(req: StartRequest): Promise<StartResult>
  /** Ends a closed tab's program and makes main forget its start key and session. */
  stopTerminal(tabId: string): void
  /** The program a tab's terminal runs in its foreground, or null when its shell sits at the prompt, has ended or cannot be read. */
  foregroundProgram(tabId: string): Promise<string | null>
  write(tabId: string, data: string): void
  resize(tabId: string, cols: number, rows: number): void
  onData(tabId: string, cb: (data: string) => void): () => void
  onExit(tabId: string, cb: (exit: ExitInfo) => void): () => void
  /** Every status signal main learned about any Claude session, with the tab it belongs to. */
  onStatusSignal(cb: (tabId: string, signal: StatusSignal) => void): () => void
  writeClipboard(text: string): void
  /** The clipboard's text, for pasting where the browser does not (Ctrl+Shift+V on macOS). */
  readClipboard(): Promise<string>
  /** Asks for a desktop notification that a session needs the Developer. */
  notify(tabId: string, tabTitle: string): void
  /** Main asks to bring a session forward, after the Developer clicked its notification. */
  onFocusTab(cb: (tabId: string) => void): () => void
  /** Every state the review reaches, as the Changes pane should show it. */
  onReviewUpdate(cb: (state: ReviewState) => void): () => void
  /** Which open sessions changed the same files, pushed whenever it changes. */
  onOverlaps(cb: (overlaps: Overlap[]) => void): () => void
  /** The conversation a Claude tab is in, pushed after each start (null for a new one) and when a session first shows its transcript. */
  onConversation(cb: (tabId: string, conversation: SavedConversation | null) => void): () => void
  /** Tells main which range the Changes pane shows and whether the Developer can see it. */
  setReviewView(view: ReviewView): void
  /** Clears the overlap warning on a session's tab, and on the tabs it overlaps with, until they overlap again. */
  clearOverlap(tabId: string): void
  /** The difference of one Change, by its path relative to the Folder. */
  reviewDiff(path: string): Promise<FileDiff>
  /** The saved dockview layout of the open Folder, or null when there is none. */
  getLayout(): Promise<unknown>
  /** Saves the dockview layout (`toJSON()`) for the open Folder. */
  saveLayout(layout: unknown): void
}
