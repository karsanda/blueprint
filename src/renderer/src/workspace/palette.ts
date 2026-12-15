import type { DockviewApi, DockviewGroupPanel } from 'dockview-react'
import { create } from 'zustand'
import { findSession } from '../terminal/session'

/** Where the palette was opened from, so its action acts there (#125). */
export interface PaletteOpen {
  api: DockviewApi
  /** The window the keyboard was in: the main window or a pop-out. */
  win: Window
  /** The pane that had the keyboard, for a new tab and zoom. */
  group: DockviewGroupPanel | undefined
  /** The terminal that had the keyboard, for find. */
  terminal: string | null
  /** What had the keyboard, to have it back when the palette closes. */
  returnTo: HTMLElement | null
}

export const usePalette = create<{ open: PaletteOpen | null }>(() => ({ open: null }))

export const closePalette = (): void => usePalette.setState({ open: null })

/** A pop-out's elements come from its own window, so `instanceof HTMLElement` would miss them. */
function isHtml(el: Element | null): el is HTMLElement {
  return el !== null && 'blur' in el && typeof el.blur === 'function'
}

export function openPalette(api: DockviewApi, win: Window): void {
  const focused = win.document.activeElement
  const panel = api.panels.find((p) => focused && findSession(p.id)?.term.textarea === focused)
  const returnTo = isHtml(focused) ? focused : null
  // Keys typed before the palette's field takes the keyboard must not reach the terminal's program.
  returnTo?.blur()
  usePalette.setState({
    open: { api, win, group: panel?.group ?? api.activeGroup, terminal: panel?.id ?? null, returnTo },
  })
}
