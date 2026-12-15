import type { BlueprintApi } from './api'
import { isFolderStatus } from './status'
import { isPreferencesPatch } from './preferences'
import { isThemeChoice } from './theme'

/** `appearance:now` is not in this table: preload asks it synchronously before the page draws. */

export type Audience = 'shell' | 'folder' | 'any'

export interface CallSpec {
  readonly channel: string
  readonly kind: 'invoke' | 'send'
  readonly audience: Audience
  readonly args: (args: readonly unknown[]) => boolean
}

export interface PushSpec {
  readonly channel: string
  readonly byTab: boolean
}

type Fields = 'e2e' | 'platform' | 'appearance'

export type PushName = Extract<keyof BlueprintApi, `on${string}`>

export interface PageCalls extends Omit<BlueprintApi, Fields | PushName> {
  /** Sent once a Folder page subscribes to close requests. */
  readonly listensForClose: () => void
}

export type CallName = keyof PageCalls

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const isString = (v: unknown): v is string => typeof v === 'string'
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean'
const isSize = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0
const anything = (): boolean => true

export function isArea(value: unknown): boolean {
  if (!isRecord(value)) return false
  return ['x', 'y', 'width', 'height'].every((k) => {
    const n = value[k]
    return typeof n === 'number' && Number.isFinite(n) && n >= 0
  })
}

export function isWaitingTabs(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (w) =>
        isRecord(w) && typeof w.tabId === 'string' && typeof w.since === 'number' && Number.isFinite(w.since),
    )
  )
}

export function isFolderKeyAction(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (value.kind === 'add-folder' || value.kind === 'toggle-sidebar' || value.kind === 'palette') return true
  if (value.kind === 'next-needs-you') return value.from === null || typeof value.from === 'string'
  const index = value.index
  return (
    value.kind === 'show-folder' &&
    typeof index === 'number' &&
    Number.isInteger(index) &&
    index >= 0 &&
    index <= 8
  )
}

export function isStartRequest(value: unknown): boolean {
  if (!isRecord(value)) return false
  const { tabId, kind, cols, rows, resume } = value
  return (
    isString(tabId) &&
    (kind === 'claude' || kind === 'shell') &&
    isSize(cols) &&
    isSize(rows) &&
    (resume === undefined || (isRecord(resume) && isString(resume.sessionId) && isString(resume.transcript)))
  )
}

export function isReviewView(value: unknown): boolean {
  if (!isRecord(value)) return false
  const { range, visible, tabId } = value
  return (
    (range === 'turn' || range === 'session') && isBoolean(visible) && (tabId === null || isString(tabId))
  )
}

function args(...checks: ((value: unknown) => boolean)[]): CallSpec['args'] {
  return (sent) => sent.length === checks.length && checks.every((check, i) => check(sent[i]))
}

interface Spec<K extends CallSpec['kind'], A extends Audience> extends CallSpec {
  readonly kind: K
  readonly audience: A
}

function invoke<const A extends Audience>(channel: string, audience: A, check = args()): Spec<'invoke', A> {
  return { channel, kind: 'invoke', audience, args: check }
}

function send<const A extends Audience>(channel: string, audience: A, check = args()): Spec<'send', A> {
  return { channel, kind: 'send', audience, args: check }
}

export const CALLS = {
  getFolder: invoke('folder:get', 'folder'),
  // 'any': the palette in a Folder's page lists the open Folders, and sets the theme, text size and Settings.
  getFolders: invoke('folders:get', 'any'),
  addFolder: invoke('folders:add', 'shell'),
  showFolder: send('folders:show', 'shell', args(isString)),
  closeFolder: send('folders:close', 'shell', args(isString)),
  setFolderStatus: send('folder:status', 'folder', args(isFolderStatus)),
  setWaiting: send('folder:waiting', 'folder', args(isWaitingTabs)),
  listensForClose: send('folder:close-ready', 'folder'),
  showThisFolder: send('folder:show', 'folder'),
  confirmCloseFolder: send('folder:close-confirmed', 'folder'),
  setFolderArea: send('folders:area', 'shell', args(isArea)),
  setSidebar: send('folders:sidebar', 'shell', args(isBoolean)),
  openRecent: send('folders:open-recent', 'shell', args(isString)),
  forgetRecent: send('folders:forget-recent', 'shell', args(isString)),
  // 'any': the keys act from whichever page has the keyboard.
  runFolderKey: send('folders:key', 'any', args(isFolderKeyAction)),
  setSettingsOpen: send('folders:settings', 'any', args(isBoolean)),
  getAppearance: invoke('appearance:get', 'any'),
  setThemeChoice: send('appearance:set', 'any', args(isThemeChoice)),
  getPreferences: invoke('preferences:get', 'any'),
  setPreferences: invoke('preferences:set', 'any', args(isPreferencesPatch)),
  getAbout: invoke('about:get', 'shell'),
  showLog: send('log:show', 'shell'),
  startTerminal: invoke('terminal:start', 'folder', args(isStartRequest)),
  stopTerminal: send('terminal:stop', 'folder', args(isString)),
  foregroundProgram: invoke('terminal:foreground', 'folder', args(isString)),
  write: send('terminal:write', 'folder', args(isString, isString)),
  resize: send('terminal:resize', 'folder', args(isString, isSize, isSize)),
  writeClipboard: send('clipboard:write', 'folder', args(isString)),
  readClipboard: invoke('clipboard:read', 'folder'),
  notify: send('status:notify', 'folder', args(isString, isString)),
  setReviewView: send('review:view', 'folder', args(isReviewView)),
  clearOverlap: send('review:clear-overlap', 'folder', args(isString)),
  reviewDiff: invoke('review:diff', 'folder', args(isString)),
  openChange: invoke('review:open', 'folder', args(isString)),
  showChange: send('review:show', 'folder', args(isString)),
  getLayout: invoke('layout:get', 'folder'),
  // Dockview's own JSON, which main only stores.
  saveLayout: send('layout:save', 'folder', args(anything)),
} satisfies Record<CallName, CallSpec>

export const PUSHES = {
  onFolders: { channel: 'folders:update', byTab: false },
  onCloseFolderRequest: { channel: 'folder:close-request', byTab: false },
  onAppearance: { channel: 'appearance:update', byTab: false },
  onPreferences: { channel: 'preferences:update', byTab: false },
  onData: { channel: 'terminal:data', byTab: true },
  onExit: { channel: 'terminal:exit', byTab: true },
  onStatusSignal: { channel: 'status:signal', byTab: false },
  onFocusTab: { channel: 'status:focus', byTab: false },
  onPalette: { channel: 'folder:palette', byTab: false },
  onReviewUpdate: { channel: 'review:update', byTab: false },
  onOverlaps: { channel: 'review:overlaps', byTab: false },
  onConversation: { channel: 'claude:conversation', byTab: false },
} as const satisfies Record<PushName, PushSpec>

type Callback<K extends PushName> =
  Parameters<BlueprintApi[K]> extends [...unknown[], infer C extends (...args: never[]) => void] ? C : never

export type PushArgs<K extends PushName> = (typeof PUSHES)[K]['byTab'] extends true
  ? [tabId: string, ...Parameters<Callback<K>>]
  : Parameters<Callback<K>>

export function callNames(): CallName[] {
  return Object.keys(CALLS).filter((name): name is CallName => name in CALLS)
}

export function pushNames(): PushName[] {
  return Object.keys(PUSHES).filter((name): name is PushName => name in PUSHES)
}

export type Push = <K extends PushName>(push: K, ...args: PushArgs<K>) => void
