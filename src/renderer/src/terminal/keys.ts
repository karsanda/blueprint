import type { FolderKeyAction, TerminalKind } from '../../../shared/api'

export interface KeyInput {
  type: string
  key: string
  code: string
  isComposing?: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
}

/** As on Linux terminals: Ctrl+C goes to the program; only Ctrl+Shift+C copies. */
export function terminalKeyAction(e: KeyInput): 'copy' | 'paste' | null {
  if (e.type !== 'keydown' || e.altKey || e.metaKey) return null
  const key = e.key.toLowerCase()
  if (e.ctrlKey && e.shiftKey && key === 'c') return 'copy'
  if (e.ctrlKey && e.shiftKey && key === 'v') return 'paste'
  if (!e.ctrlKey && e.shiftKey && key === 'insert') return 'paste'
  return null
}

export type Direction = 'left' | 'right' | 'up' | 'down'

export type WorkspaceAction =
  | { kind: 'focus' | 'move'; direction: Direction }
  | { kind: 'next-tab' | 'previous-tab' | 'zoom' }
  | { kind: 'new'; tab: TerminalKind }

const DIRECTIONS: Record<string, Direction> = { KeyH: 'left', KeyJ: 'down', KeyK: 'up', KeyL: 'right' }

const OTHER_KEYS: Record<string, WorkspaceAction> = {
  KeyT: { kind: 'new', tab: 'shell' },
  KeyN: { kind: 'new', tab: 'claude' },
  KeyZ: { kind: 'zoom' },
}

/** Arrows stay with the program: programs tell Ctrl+Shift+arrows apart from Ctrl+arrows. */
export function workspaceKeyAction(e: KeyInput): WorkspaceAction | null {
  if (e.type !== 'keydown' || e.isComposing || e.metaKey || !e.ctrlKey) return null
  if (e.code === 'Tab') return e.altKey ? null : { kind: e.shiftKey ? 'previous-tab' : 'next-tab' }
  if (!e.shiftKey) return null
  const direction = DIRECTIONS[e.code]
  if (direction) return { kind: e.altKey ? 'move' : 'focus', direction }
  return e.altKey ? null : (OTHER_KEYS[e.code] ?? null)
}

/** By physical key, since Shift turns a digit into a symbol. */
export function folderKeyAction(e: KeyInput): FolderKeyAction | null {
  if (e.type !== 'keydown' || e.isComposing || e.metaKey || e.altKey || !e.ctrlKey || !e.shiftKey) return null
  if (e.code === 'KeyO') return { kind: 'add-folder' }
  if (e.code === 'KeyB') return { kind: 'toggle-sidebar' }
  // Y for you. The page that has the keyboard says which tab it is in.
  if (e.code === 'KeyY') return { kind: 'next-needs-you', from: null }
  const digit = /^Digit([1-9])$/.exec(e.code)?.[1]
  return digit ? { kind: 'show-folder', index: Number(digit) - 1 } : null
}
