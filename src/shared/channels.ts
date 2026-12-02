import type { BlueprintApi } from './api'
import { isFolderStatus } from './status'
import { isThemeChoice } from './theme'

/**
 * Every call between Blueprint's pages and main, in one table. Preload builds `window.blueprint` from it,
 * and main answers each call only from the page it is for, with arguments its check accepts.
 *
 * `appearance:now` is not here: preload asks it synchronously before the page draws, and main answers it
 * apart.
 */

/** Who may make a call: the window's shell page, a Folder's page, or either. */
export type Audience = 'shell' | 'folder' | 'any'

/** A page-to-main call: `invoke` waits for main's answer, `send` does not. */
export interface CallSpec {
  readonly channel: string
  readonly kind: 'invoke' | 'send'
  readonly audience: Audience
  /** Whether the arguments a page sent are ones main can act on. */
  readonly args: (args: readonly unknown[]) => boolean
}

/** A main-to-page push. `byTab` pushes start with a tab id, and each subscription hears one tab's. */
export interface PushSpec {
  readonly channel: string
  readonly byTab: boolean
}

/** Fields of `window.blueprint` that preload fills in itself, not through a channel. */
type Fields = 'e2e' | 'platform' | 'appearance'

/** The `window.blueprint` methods that subscribe to pushes from main. */
export type PushName = Extract<keyof BlueprintApi, `on${string}`>

/** Every page-to-main call: `window.blueprint`'s, and the one preload makes itself. */
export interface PageCalls extends Omit<BlueprintApi, Fields | PushName> {
  /** A Folder page answers close requests from now on: sent once it subscribes to them. */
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

/** Whether a page sent a usable area: four finite numbers, none below 0. */
export function isArea(value: unknown): boolean {
  if (!isRecord(value)) return false
  return ['x', 'y', 'width', 'height'].every((k) => {
    const n = value[k]
    return typeof n === 'number' && Number.isFinite(n) && n >= 0
  })
}

/** Whether a page sent a Folder key's action: a kind it knows, and for a Folder's number, 0 to 8. */
export function isFolderKeyAction(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (value.kind === 'add-folder' || value.kind === 'toggle-sidebar') return true
  const index = value.index
  return (
    value.kind === 'show-folder' &&
    typeof index === 'number' &&
    Number.isInteger(index) &&
    index >= 0 &&
    index <= 8
  )
}

/** Whether a page asked for a start main can make: a tab, a kind, a size and maybe a conversation. */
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

/** Whether a page sent what its Changes pane shows. */
export function isReviewView(value: unknown): boolean {
  if (!isRecord(value)) return false
  const { range, visible, tabId } = value
  return (
    (range === 'turn' || range === 'session') && isBoolean(visible) && (tabId === null || isString(tabId))
  )
}

/** A check that takes exactly these arguments, each passing its own check. */
function args(...checks: ((value: unknown) => boolean)[]): CallSpec['args'] {
  return (sent) => sent.length === checks.length && checks.every((check, i) => check(sent[i]))
}

/** One call's entry, with its kind and audience as literals, so main's handlers know their caller. */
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
  getFolders: invoke('folders:get', 'shell'),
  addFolder: invoke('folders:add', 'shell'),
  showFolder: send('folders:show', 'shell', args(isString)),
  closeFolder: send('folders:close', 'shell', args(isString)),
  setFolderStatus: send('folder:status', 'folder', args(isFolderStatus)),
  listensForClose: send('folder:close-ready', 'folder'),
  showThisFolder: send('folder:show', 'folder'),
  confirmCloseFolder: send('folder:close-confirmed', 'folder'),
  setFolderArea: send('folders:area', 'shell', args(isArea)),
  setSidebar: send('folders:sidebar', 'shell', args(isBoolean)),
  openRecent: send('folders:open-recent', 'shell', args(isString)),
  forgetRecent: send('folders:forget-recent', 'shell', args(isString)),
  // The keys act from whichever Blueprint page has the keyboard: the shell page or a Folder page.
  runFolderKey: send('folders:key', 'any', args(isFolderKeyAction)),
  setSettingsOpen: send('folders:settings', 'shell', args(isBoolean)),
  getAppearance: invoke('appearance:get', 'any'),
  setThemeChoice: send('appearance:set', 'shell', args(isThemeChoice)),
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
  getLayout: invoke('layout:get', 'folder'),
  // The layout is dockview's own JSON, which main only stores.
  saveLayout: send('layout:save', 'folder', args(anything)),
} satisfies Record<CallName, CallSpec>

export const PUSHES = {
  onFolders: { channel: 'folders:update', byTab: false },
  onCloseFolderRequest: { channel: 'folder:close-request', byTab: false },
  onAppearance: { channel: 'appearance:update', byTab: false },
  onData: { channel: 'terminal:data', byTab: true },
  onExit: { channel: 'terminal:exit', byTab: true },
  onStatusSignal: { channel: 'status:signal', byTab: false },
  onFocusTab: { channel: 'status:focus', byTab: false },
  onReviewUpdate: { channel: 'review:update', byTab: false },
  onOverlaps: { channel: 'review:overlaps', byTab: false },
  onConversation: { channel: 'claude:conversation', byTab: false },
} as const satisfies Record<PushName, PushSpec>

/** The callback a push's subscription takes: its last parameter. */
type Callback<K extends PushName> =
  Parameters<BlueprintApi[K]> extends [...unknown[], infer C extends (...args: never[]) => void] ? C : never

/** What main sends with a push: the tab first for a `byTab` one, then what the callback hears. */
export type PushArgs<K extends PushName> = (typeof PUSHES)[K]['byTab'] extends true
  ? [tabId: string, ...Parameters<Callback<K>>]
  : Parameters<Callback<K>>

/** Every call's name, in the table's order. */
export function callNames(): CallName[] {
  return Object.keys(CALLS).filter((name): name is CallName => name in CALLS)
}

/** Every push's name, in the table's order. */
export function pushNames(): PushName[] {
  return Object.keys(PUSHES).filter((name): name is PushName => name in PUSHES)
}

/** Sends one push to a page. */
export type Push = <K extends PushName>(push: K, ...args: PushArgs<K>) => void
