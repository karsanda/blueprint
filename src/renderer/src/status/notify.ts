import type { DockviewApi } from 'dockview-react'
import { findLifecycle, useTabs } from '../terminal/lifecycle'

export function focusTab(api: DockviewApi, tabId: string): void {
  const panel = api.getPanel(tabId)
  if (!panel) return
  if (api.hasMaximizedGroup() && !panel.group.api.isMaximized()) api.exitMaximizedGroup()
  panel.api.setActive()
  const location = panel.group.api.location
  if (location.type === 'popout') location.getWindow().focus()
  // The pane is hidden until dockview has laid out again, and a hidden terminal cannot take focus.
  requestAnimationFrame(() => findLifecycle(tabId)?.focus())
}

export function installNotifications(api: DockviewApi): () => void {
  const unsubscribe = useTabs.subscribe((state, prev) => {
    for (const [tabId, tab] of Object.entries(state.tabs)) {
      if (tab.claude === 'needs-you' && prev.tabs[tabId]?.claude !== 'needs-you') {
        window.blueprint.notify(tabId, api.getPanel(tabId)?.title ?? tabId)
      }
    }
  })
  const offFocus = window.blueprint.onFocusTab((tabId) => focusTab(api, tabId))
  return () => {
    unsubscribe()
    offFocus()
  }
}
