import type { DockviewApi } from 'dockview-react'
import { isClaudeTab, isShellTab, terminalPanel } from '../terminal/tab'

export function addDefaultPanels(api: DockviewApi): void {
  const firstClaude = api.panels.find((p) => isClaudeTab(p.id))
  const fresh = !firstClaude
  const inactive = !fresh
  const claude = terminalPanel('claude', 1)
  const claudeId = firstClaude?.id ?? claude.id
  if (fresh) api.addPanel(claude)
  // Changes first, so the shell then splits only Claude's pane.
  if (!api.getPanel('changes')) {
    api.addPanel({
      id: 'changes',
      component: 'changes',
      title: 'Changes',
      inactive,
      position: { referencePanel: claudeId, direction: 'right' },
    })
  }
  // Any shell counts: shell-1 may have closed.
  if (!api.panels.some((p) => isShellTab(p.id))) {
    api.addPanel({
      ...terminalPanel('shell', 1),
      inactive,
      position: { referencePanel: claudeId, direction: 'below' },
    })
  }
  if (fresh) api.getPanel(claudeId)?.api.setActive()
}
