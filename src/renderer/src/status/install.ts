import { findLifecycle } from '../terminal/lifecycle'

/** Feeds the status signals main hears into each session's status. */
export function installStatus(): void {
  window.blueprint.onStatusSignal((tabId, signal) => findLifecycle(tabId)?.signal(signal))
}
