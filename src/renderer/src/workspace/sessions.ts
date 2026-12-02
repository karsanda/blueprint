import type { DockviewApi, DockviewGroupPanel } from 'dockview-react'
import type { TerminalKind } from '../../../shared/api'
import { focusTab } from '../status/notify'
import { findLifecycle } from '../terminal/lifecycle'
import { TabNumbers, tabKind } from '../terminal/tab'

const numbers = new TabNumbers()

export function openTab(api: DockviewApi, group: DockviewGroupPanel, kind: TerminalKind): void {
  const panel = numbers.next(
    kind,
    api.panels.map((p) => p.id),
  )
  api.addPanel({ ...panel, position: { referenceGroup: group } })
  focusTab(api, panel.id)
}

export function closeTab(api: DockviewApi, tabId: string): void {
  const kind = tabKind(tabId)
  if (!kind || api.panels.filter((p) => tabKind(p.id) === kind).length <= 1) return
  numbers.used(tabId)
  const panel = api.getPanel(tabId)
  const hadFocus = panel?.api.isActive === true
  if (panel) api.removePanel(panel)
  findLifecycle(tabId)?.close()
  const next = hadFocus ? api.activePanel : undefined
  if (next && tabKind(next.id)) focusTab(api, next.id)
}
