import type { ClaudeStatus, WaitingTab } from '../../../shared/api'
import { mostUrgent } from '../../../shared/status'
import { claudeStatuses, type TabState, useTabs } from '../terminal/lifecycle'

/** Tells main the Folder's most urgent status, and which Claude tabs wait since when (#124). */
export function installFolderStatus(): () => void {
  let sent: ClaudeStatus | null | undefined
  let waiting = new Map<string, number>()
  const send = (tabs: Record<string, TabState>): void => {
    const statuses = claudeStatuses(tabs)
    const status = mostUrgent(Object.values(statuses))
    if (status !== sent) {
      sent = status
      window.blueprint.setFolderStatus(status)
    }
    const now = new Map<string, number>()
    for (const [tabId, s] of Object.entries(statuses)) {
      if (s === 'needs-you') now.set(tabId, waiting.get(tabId) ?? Date.now())
    }
    const changed = now.size !== waiting.size || [...now.keys()].some((tabId) => !waiting.has(tabId))
    waiting = now
    if (changed) {
      const list: WaitingTab[] = [...now].map(([tabId, since]) => ({ tabId, since }))
      window.blueprint.setWaiting(list)
    }
  }
  send(useTabs.getState().tabs)
  return useTabs.subscribe((s) => send(s.tabs))
}
