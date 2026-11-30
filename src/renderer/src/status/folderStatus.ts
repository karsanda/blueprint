import type { ClaudeStatus } from '../../../shared/api'
import { mostUrgent } from '../../../shared/status'
import { useClaudeStatus } from './store'

/**
 * Tells the window this Folder's most urgent Claude status: once when installed, then whenever it changes.
 * Returns the function that stops it.
 */
export function installFolderStatus(): () => void {
  let sent: ClaudeStatus | null | undefined
  const send = (tabs: Record<string, ClaudeStatus | undefined>): void => {
    const status = mostUrgent(Object.values(tabs))
    if (status === sent) return
    sent = status
    window.blueprint.setFolderStatus(status)
  }
  send(useClaudeStatus.getState().tabs)
  return useClaudeStatus.subscribe((s) => send(s.tabs))
}
