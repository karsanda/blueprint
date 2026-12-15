export interface FolderState {
  folder: string | null
  problem?: string
}

export interface FolderEntry {
  id: string
  folder: string
  name: string
  parent: string
  status: ClaudeStatus | null
}

export interface RecentFolder {
  folder: string
  name: string
  parent: string
}

export interface FoldersState {
  open: FolderEntry[]
  shown: string | null
  recent: RecentFolder[]
  sidebar: boolean
  settings: boolean
  problem?: string
}

export type Theme = 'blueprint' | 'light' | 'dark'
export type ThemeChoice = Theme | 'system'
export type TextSize = 'smaller' | 'default' | 'larger' | 'largest'
/** Choices that hold for every Folder, kept beside the colour theme. */
export interface Preferences {
  textSize: TextSize
  notifications: boolean
  /** As the Developer typed them; each Claude session that starts after a change gets them. */
  claudeOptions: string
}
export interface About {
  version: string
  system: string
  /** Null when Blueprint cannot find Claude Code; a null version when it gave none in time. */
  claude: { path: string; version: string | null } | null
  /** This launch's log file, or null when Blueprint could not start one. */
  log: string | null
}
export interface Appearance {
  choice: ThemeChoice
  theme: Theme
}

export type FolderKeyAction =
  | { kind: 'add-folder' }
  | { kind: 'toggle-sidebar' }
  /** From 0, the first open Folder. */
  | { kind: 'show-folder'; index: number }
  /** From the tab with the keyboard, or null where none has it, such as the sidebar. */
  | { kind: 'next-needs-you'; from: string | null }
  /** From the shell page while a Folder shows: the palette opens in that Folder's page, which lies over it. */
  | { kind: 'palette' }

/** A Claude tab that shows Needs you, since when, in milliseconds since the epoch. */
export interface WaitingTab {
  tabId: string
  since: number
}

export interface FolderArea {
  x: number
  y: number
  width: number
  height: number
}

export type TerminalKind = 'claude' | 'shell'

export type StartFailure =
  | { reason: 'not-installed'; message: string; fix: string }
  | { reason: 'spawn-failed'; message: string }

export interface SavedConversation {
  sessionId: string
  transcript: string
}

export interface StartRequest {
  tabId: string
  kind: TerminalKind
  cols: number
  rows: number
  /** First start in a run only; main checks it. */
  resume?: SavedConversation
}

export type StartResult =
  | {
      ok: true
      pid: number
      resumed?: boolean
      heldElsewhere?: boolean
      hooksBlocked?: string
    }
  | { ok: false; failure: StartFailure }

export interface ExitInfo {
  exitCode: number
  signal?: number
}

export type ClaudeStatus = 'idle' | 'working' | 'needs-you'

export type StatusSignal =
  | { kind: 'prompt' } // UserPromptSubmit
  | { kind: 'asks' } // PermissionRequest, or a Notification whose type means the session waits
  | { kind: 'tool-done' } // PostToolUse
  | { kind: 'stop' } // Stop
  | { kind: 'interrupted' } // the transcript gained an interrupt line
  | { kind: 'typed' } // renderer only

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

export type ReviewRange = 'turn' | 'session'
export interface ReviewView {
  range: ReviewRange
  visible: boolean
  tabId: string | null
}
export interface Change {
  path: string
  /** Git's id of the new content, or of the removed content for a deleted file. */
  id: string
  kind: 'added' | 'modified' | 'deleted'
  added: number
  removed: number
  binary: boolean
  /** Tab ids, in order of first touch. Empty: changed outside Claude. */
  by: string[]
}
export interface Overlap {
  tabId: string
  others: string[]
  paths: string[]
}
export type ReviewState =
  | { kind: 'no-git'; message: string }
  | { kind: 'waiting'; message: string }
  | { kind: 'changes'; range: ReviewRange; changes: Change[]; note?: string }
export type FileDiff =
  | { kind: 'text'; patch: string; byClaude: boolean }
  | { kind: 'binary' }
  | { kind: 'none' }

export interface BlueprintApi {
  e2e: boolean
  platform: string
  /** Read synchronously, so the page draws in its theme from the first paint. */
  appearance: Appearance | null
  getFolder(): Promise<FolderState>
  getFolders(): Promise<FoldersState>
  onFolders(cb: (state: FoldersState) => void): () => void
  addFolder(): Promise<void>
  showFolder(id: string): void
  closeFolder(id: string): void
  setFolderStatus(status: ClaudeStatus | null): void
  /** The Folder's Claude tabs that show Needs you. */
  setWaiting(waiting: WaitingTab[]): void
  /**
   * Subscribing tells main the page answers close requests; unsubscribing does not tell main, so keep one
   * subscription for as long as the page lives.
   */
  onCloseFolderRequest(cb: () => void): () => void
  showThisFolder(): void
  confirmCloseFolder(): void
  setFolderArea(area: FolderArea): void
  setSidebar(shown: boolean): void
  openRecent(folder: string): void
  forgetRecent(folder: string): void
  runFolderKey(action: FolderKeyAction): void
  setSettingsOpen(open: boolean): void
  getAppearance(): Promise<Appearance>
  onAppearance(cb: (appearance: Appearance) => void): () => void
  setThemeChoice(choice: ThemeChoice): void
  getPreferences(): Promise<Preferences>
  onPreferences(cb: (preferences: Preferences) => void): () => void
  /** Resolves to why main refused the change, or null once it holds. */
  setPreferences(patch: Partial<Preferences>): Promise<string | null>
  getAbout(): Promise<About>
  /** Shows this launch's log file in the desktop's file manager. */
  showLog(): void
  startTerminal(req: StartRequest): Promise<StartResult>
  stopTerminal(tabId: string): void
  foregroundProgram(tabId: string): Promise<string | null>
  write(tabId: string, data: string): void
  resize(tabId: string, cols: number, rows: number): void
  onData(tabId: string, cb: (data: string) => void): () => void
  onExit(tabId: string, cb: (exit: ExitInfo) => void): () => void
  onStatusSignal(cb: (tabId: string, signal: StatusSignal) => void): () => void
  writeClipboard(text: string): void
  /** For pasting where the browser does not (Ctrl+Shift+V on macOS). */
  readClipboard(): Promise<string>
  notify(tabId: string, tabTitle: string): void
  onFocusTab(cb: (tabId: string) => void): () => void
  onPalette(cb: () => void): () => void
  onReviewUpdate(cb: (state: ReviewState) => void): () => void
  onOverlaps(cb: (overlaps: Overlap[]) => void): () => void
  onConversation(cb: (tabId: string, conversation: SavedConversation | null) => void): () => void
  setReviewView(view: ReviewView): void
  clearOverlap(tabId: string): void
  reviewDiff(path: string): Promise<FileDiff>
  /** Opens a listed Change in the desktop's app for it; the desktop's answer when it cannot, else null. */
  openChange(path: string): Promise<string | null>
  /** Shows a listed Change in the desktop's file manager. */
  showChange(path: string): void
  getLayout(): Promise<unknown>
  saveLayout(layout: unknown): void
}
