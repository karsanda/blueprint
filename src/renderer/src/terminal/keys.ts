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

export type TerminalAction = 'copy' | 'paste' | 'find'

/**
 * As on Linux terminals: Ctrl+C goes to the program; only Ctrl+Shift+C copies. Ctrl+Shift+F would reach a
 * program as Ctrl+F, which it still gets on its own key. On macOS, Cmd+F finds: no app menu item takes it.
 */
export function terminalKeyAction(e: KeyInput, mac = false): TerminalAction | null {
  if (e.type !== 'keydown' || e.altKey) return null
  const key = e.key.toLowerCase()
  if (e.metaKey) return mac && !e.ctrlKey && !e.shiftKey && key === 'f' ? 'find' : null
  if (e.ctrlKey && e.shiftKey && key === 'c') return 'copy'
  if (e.ctrlKey && e.shiftKey && key === 'v') return 'paste'
  if (e.ctrlKey && e.shiftKey && key === 'f') return 'find'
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

/** Ctrl+Shift+P opens the palette, as in editors; Cmd+Shift+P on macOS. By physical key, as the Folder keys. */
export function paletteKey(e: KeyInput, mac = false): boolean {
  if (e.type !== 'keydown' || e.isComposing || e.altKey || !e.shiftKey || e.code !== 'KeyP') return false
  if (e.metaKey) return mac && !e.ctrlKey
  return e.ctrlKey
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
