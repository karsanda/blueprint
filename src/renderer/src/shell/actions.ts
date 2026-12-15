import type { TextSize, ThemeChoice } from '../../../shared/api'
import { TEXT_SIZES } from '../../../shared/preferences'
import { chordLabel, KEY_GROUPS, keyGroups, type KeyAction, type KeyRow } from './key_sheet'
import { SIZE_LABEL, THEME_CHOICES, THEME_LABEL } from './labels'

/** What a palette entry does (#125). */
export type ActionId =
  | Exclude<KeyAction, 'palette' | 'show-folder'>
  | 'settings'
  | `show-folder:${number}`
  | `theme:${ThemeChoice}`
  | `size:${TextSize}`

export interface PaletteEntry {
  id: ActionId
  title: string
  /** The keys that do it, as Keys in Settings names them. */
  keys?: string
}

export interface PaletteContext {
  platform: string
  /** In a Folder's page, where its panes are; false on the start screen and in Settings. */
  inFolder: boolean
  /** A terminal had the keyboard, so find has one to search. */
  terminal: boolean
  /** The open Folders, in the sidebar's order. */
  folders: { name: string }[]
}

/** These act on the panes, so they need a Folder's page. */
const IN_FOLDER: readonly KeyAction[] = ['new-claude', 'new-shell', 'zoom', 'find']

/** The rows for an action, on this platform: the Cmd keys join the others on macOS. */
function rowsFor(action: KeyAction, platform: string): KeyRow[] {
  return keyGroups(platform)
    .flatMap((g) => g.rows)
    .filter((r) => r.action === action)
}

function keysOf(rows: KeyRow[]): string | undefined {
  const keys = rows.flatMap((r) => r.chords.map(chordLabel)).join(', ')
  return keys || undefined
}

const withKeys = (entry: PaletteEntry, keys: string | undefined): PaletteEntry =>
  keys ? { ...entry, keys } : entry

/**
 * The palette reads the same rows as Keys in Settings, so an action with a key shows in both. Actions with no
 * key, such as the theme, follow.
 */
export function paletteEntries(ctx: PaletteContext): PaletteEntry[] {
  const entries: PaletteEntry[] = []
  const seen = new Set<KeyAction>()
  for (const row of KEY_GROUPS.flatMap((g) => g.rows)) {
    const action = row.action
    if (!action || action === 'palette' || seen.has(action)) continue
    seen.add(action)
    if (IN_FOLDER.includes(action) && !ctx.inFolder) continue
    if (action === 'find' && !ctx.terminal) continue
    if (action === 'show-folder') {
      ctx.folders.forEach((f, i) => {
        // Only the first nine have a key.
        const keys = i < 9 ? chordLabel({ ctrl: true, shift: true, codes: [`Digit${i + 1}`] }) : undefined
        entries.push(withKeys({ id: `show-folder:${i}`, title: `Show Folder: ${f.name}` }, keys))
      })
      continue
    }
    entries.push(withKeys({ id: action, title: row.does }, keysOf(rowsFor(action, ctx.platform))))
  }
  entries.push({ id: 'settings', title: 'Open Settings' })
  for (const choice of THEME_CHOICES)
    entries.push({ id: `theme:${choice}`, title: `Theme: ${THEME_LABEL[choice]}` })
  for (const size of TEXT_SIZES) entries.push({ id: `size:${size}`, title: `Text size: ${SIZE_LABEL[size]}` })
  return entries
}

/** Every word typed must be in the title, in any case and order; the list keeps its own order. */
export function filterEntries(entries: PaletteEntry[], query: string): PaletteEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((e) => {
    const title = e.title.toLowerCase()
    return words.every((w) => title.includes(w))
  })
}

/**
 * Runs an action that needs no pane: main does it, whichever page asks. `from` is the tab with the keyboard,
 * where Ctrl+Shift+Y starts looking. Returns false for a pane action, which the Folder's page runs itself.
 */
export function runAppAction(id: ActionId, from: string | null): boolean {
  const api = window.blueprint
  if (id === 'add-folder' || id === 'toggle-sidebar') api.runFolderKey({ kind: id })
  else if (id === 'next-needs-you') api.runFolderKey({ kind: id, from })
  else if (id === 'settings') api.setSettingsOpen(true)
  else if (id.startsWith('show-folder:'))
    api.runFolderKey({ kind: 'show-folder', index: Number(id.slice(12)) })
  else if (id.startsWith('theme:')) {
    const choice = THEME_CHOICES.find((c) => `theme:${c}` === id)
    if (choice) api.setThemeChoice(choice)
  } else if (id.startsWith('size:')) {
    const size = TEXT_SIZES.find((s) => `size:${s}` === id)
    if (size) void api.setPreferences({ textSize: size })
  } else return false
  return true
}
