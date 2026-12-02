import type { ClaudeStatus } from '../../../shared/api'
import { mostUrgent } from '../../../shared/status'
import { claudeStatuses, type TabState, useTabs } from '../terminal/lifecycle'

/**
 * Tells the window this Folder's most urgent Claude status: once when installed, then whenever it changes.
 * Returns the function that stops it.
 */
export function installFolderStatus(): () => void {
  let sent: ClaudeStatus | null | undefined
  const send = (tabs: Record<string, TabState>): void => {
    const status = mostUrgent(Object.values(claudeStatuses(tabs)))
    if (status === sent) return
    sent = status
    window.blueprint.setFolderStatus(status)
  }
  send(useTabs.getState().tabs)
  return useTabs.subscribe((s) => send(s.tabs))
}
