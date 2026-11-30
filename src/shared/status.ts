import type { ClaudeStatus, StatusSignal } from './api'

/** Folds one signal into a Claude session's status. */
export function nextStatus(current: ClaudeStatus, signal: StatusSignal): ClaudeStatus {
  if (signal.kind === 'prompt') return 'working'
  if (signal.kind === 'asks') return 'needs-you'
  if (signal.kind === 'stop' || signal.kind === 'interrupted') return 'idle'
  if (signal.kind === 'tool-done') return current === 'needs-you' ? 'needs-you' : 'working'
  return current === 'needs-you' ? 'working' : current
}

/** The most urgent of some sessions' statuses: Needs you, then Working, then Idle. `null` when none runs. */
export function mostUrgent(statuses: Iterable<ClaudeStatus | undefined>): ClaudeStatus | null {
  let found: ClaudeStatus | null = null
  for (const status of statuses) {
    if (status === 'needs-you') return status
    if (status === 'working' || (status === 'idle' && found === null)) found = status
  }
  return found
}

/** Whether a page sent a Folder status: `null` or one of the three statuses. */
export function isFolderStatus(value: unknown): value is ClaudeStatus | null {
  return value === null || value === 'idle' || value === 'working' || value === 'needs-you'
}

/** The window title, naming the sessions that wait for the Developer. */
export function windowTitle(waiting: string[]): string {
  if (waiting.length === 0) return 'Blueprint'
  return `Needs you: ${waiting.join(', ')} — Blueprint`
}
