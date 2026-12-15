import type { DockviewApi, DockviewGroupPanel } from 'dockview-react'
import { focusTab } from '../status/notify'
import {
  type Direction,
  folderKeyAction,
  paletteKey,
  type WorkspaceAction,
  workspaceKeyAction,
} from '../terminal/keys'
import { findSession } from '../terminal/session'
import { tabKind } from '../terminal/tab'
import { openPalette } from './palette'
import { openTab } from './sessions'

/**
 * As dockview's `adjacentGroupInDirection`, but skipping panes with no size: dockview keeps a popped-out
 * pane's place in the grid as a hidden pane, which must never take a tab or the keyboard.
 */
export function neighbourInDirection(
  api: DockviewApi,
  group: DockviewGroupPanel,
  direction: Direction,
): DockviewGroupPanel | undefined {
  if (group.api.location.type !== 'grid') return undefined
  const from = group.element.getBoundingClientRect()
  const fromX = from.left + from.width / 2
  const fromY = from.top + from.height / 2
  let best: DockviewGroupPanel | undefined
  let bestDistance = Number.POSITIVE_INFINITY
  for (const candidate of api.groups) {
    if (candidate === group || candidate.api.location.type !== 'grid' || !candidate.api.isVisible) continue
    const rect = candidate.element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) continue
    const dx = rect.left + rect.width / 2 - fromX
    const dy = rect.top + rect.height / 2 - fromY
    const across = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx)
    const along = { left: -dx, right: dx, up: -dy, down: dy }[direction]
    if (along <= 0 || along < across) continue
    const distance = dx * dx + dy * dy
    if (distance < bestDistance) {
      bestDistance = distance
      best = candidate
    }
  }
  return best
}

/** A pane without a terminal blurs the old one, which would keep the keyboard. */
function giveKeyboard(api: DockviewApi, tabId: string): void {
  focusTab(api, tabId)
  if (findSession(tabId)) return
  const doc = api.getPanel(tabId)?.group.element.ownerDocument
  const active = doc?.activeElement
  if (active && 'blur' in active && typeof active.blur === 'function') active.blur()
}

export function runWorkspaceAction(
  api: DockviewApi,
  action: WorkspaceAction,
  from?: DockviewGroupPanel,
): void {
  const group = from ?? api.activeGroup
  switch (action.kind) {
    case 'focus': {
      const target = group && neighbourInDirection(api, group, action.direction)
      if (target?.activePanel) giveKeyboard(api, target.activePanel.id)
      return
    }
    case 'move': {
      const panel = group?.activePanel
      const target = group && neighbourInDirection(api, group, action.direction)
      if (!panel || !target) return
      panel.api.moveTo({ group: target, position: 'center' })
      giveKeyboard(api, panel.id)
      return
    }
    case 'next-tab':
    case 'previous-tab': {
      const panels = group?.panels ?? []
      const at = panels.findIndex((p) => p.id === group?.activePanel?.id)
      if (at < 0 || panels.length < 2) return
      const step = action.kind === 'next-tab' ? 1 : -1
      const next = panels[(at + step + panels.length) % panels.length]
      if (next) giveKeyboard(api, next.id)
      return
    }
    case 'new': {
      const holds = (g: DockviewGroupPanel) => g.panels.some((p) => tabKind(p.id) === action.tab)
      const target = group && holds(group) ? group : api.groups.find(holds)
      if (target) openTab(api, target, action.tab)
      return
    }
    case 'zoom':
      if (api.hasMaximizedGroup()) api.exitMaximizedGroup()
      else group?.api.maximize()
      return
  }
}

/** dockview may not have made the focused pane active yet. */
function groupWithKeyboard(api: DockviewApi, win: Window): DockviewGroupPanel | undefined {
  const focused = win.document.activeElement
  return api.panels.find((p) => focused && findSession(p.id)?.term.textarea === focused)?.group
}

function overlayOpen(api: DockviewApi): boolean {
  const windows = [window, ...api.getPopouts().map((p) => p.window)]
  return windows.some((w) => w?.document.querySelector('[role="dialog"], [role="menu"]'))
}

/** Capture phase, so a handled key never reaches the terminal or its program. */
export function installKeys(api: DockviewApi): () => void {
  const listen = (win: Window): (() => void) => {
    const onKey = (e: KeyboardEvent): void => {
      if (win.document.activeElement?.classList.contains('bp-tab-name')) return
      if (overlayOpen(api)) return
      if (paletteKey(e, window.blueprint.platform === 'darwin')) {
        e.preventDefault()
        e.stopPropagation()
        openPalette(api, win)
        return
      }
      const folderAction = folderKeyAction(e)
      if (folderAction) {
        e.preventDefault()
        e.stopPropagation()
        window.blueprint.runFolderKey(
          folderAction.kind === 'next-needs-you'
            ? { ...folderAction, from: api.activePanel?.id ?? null }
            : folderAction,
        )
        return
      }
      const action = workspaceKeyAction(e)
      if (!action) return
      e.preventDefault()
      e.stopPropagation()
      runWorkspaceAction(api, action, groupWithKeyboard(api, win))
    }
    win.addEventListener('keydown', onKey, true)
    return () => win.removeEventListener('keydown', onKey, true)
  }
  // dockview reports a pop-out's removal after its window is gone, so listeners are kept by group id.
  const offMain = listen(window)
  const offs = new Map<string, () => void>()
  const add = (id: string, win: Window | null): void => {
    if (win && !offs.has(id)) offs.set(id, listen(win))
  }
  for (const p of api.getPopouts()) add(p.id, p.window)
  const subs = [
    api.onDidAddPopoutGroup((p) => add(p.id, p.window)),
    api.onDidRemovePopoutGroup((p) => {
      offs.get(p.id)?.()
      offs.delete(p.id)
    }),
  ]
  // The key pressed in the shell page while this Folder shows: the palette opens over the main window.
  const offPalette = window.blueprint.onPalette(() => {
    if (!overlayOpen(api)) openPalette(api, window)
  })
  return () => {
    for (const sub of subs) sub.dispose()
    offMain()
    offPalette()
    for (const off of offs.values()) off()
    offs.clear()
  }
}
