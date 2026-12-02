import type { DockviewApi, SerializedDockview } from 'dockview-react'
import { mergeReview } from './mergeReview'
import { isClaudeTab, isTerminalPanel, tabKind } from '../terminal/tab'

const SAVE_DELAY_MS = 500

function isSerialized(value: unknown): value is SerializedDockview {
  return typeof value === 'object' && value !== null && 'grid' in value && 'panels' in value
}

/**
 * Whether a restored panel is one Blueprint makes: the Changes panel, or the terminal its id names
 * (`claude-<n>`, `shell-<n>`).
 */
function isExpected(api: DockviewApi, id: string): boolean {
  const panel = api.getPanel(id)
  if (!panel) return false
  const component = panel.api.component
  if (tabKind(id)) return isTerminalPanel({ id, component, params: panel.params })
  return id === 'changes' && component === 'changes'
}

/**
 * Loads a saved layout. A layout saved with Changes and Difference apart loads with one Changes pane in
 * Difference's place. Gives `false`, with the dock cleared, when the JSON doesn't load, lacks a Claude tab,
 * or holds a panel that isn't Changes, a Claude session or a shell; the caller then adds the default panes.
 */
export function restoreLayout(api: DockviewApi, saved: unknown): boolean {
  try {
    if (!isSerialized(saved)) throw new Error('not a dockview layout')
    api.fromJSON(mergeReview(saved))
  } catch {
    api.clear()
    return false
  }
  if (!api.panels.some((p) => isClaudeTab(p.id)) || !api.panels.every((p) => isExpected(api, p.id))) {
    api.clear()
    return false
  }
  // dockview saves a zoomed layout with the zoom recorded apart from the sizes, and loads it zoomed.
  if (api.hasMaximizedGroup()) api.exitMaximizedGroup()
  return true
}

/**
 * Saves the layout 500 ms after the last change. dockview leaves a zoom before it serialises, so
 * the sizes saved are the unzoomed ones. A save still waiting when the window unloads or the
 * saving is disposed is sent at once.
 */
export function installLayoutSaving(api: DockviewApi): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = (): void => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    window.blueprint.saveLayout(api.toJSON())
  }
  const sub = api.onDidLayoutChange(() => {
    clearTimeout(timer)
    timer = setTimeout(flush, SAVE_DELAY_MS)
  })
  window.addEventListener('beforeunload', flush)
  return () => {
    flush()
    window.removeEventListener('beforeunload', flush)
    sub.dispose()
  }
}
