/** A Claude session that shows Needs you, and since when, in milliseconds since the epoch. */
export interface Waiting {
  folder: string
  tabId: string
  since: number
}

/**
 * The session to go to from `from`: the one that began to wait after it, oldest first, so none waits forever.
 * From a session that is not waiting, or from no session, it is the oldest. After the newest comes the
 * oldest again. Undefined when none waits.
 */
export function nextWaiting(
  waiting: readonly Waiting[],
  from: { folder: string; tabId: string | null } | null,
): Waiting | undefined {
  const order = waiting.toSorted((a, b) => a.since - b.since)
  const at = order.findIndex((w) => w.folder === from?.folder && w.tabId === from.tabId)
  return order[(at + 1) % order.length]
}
