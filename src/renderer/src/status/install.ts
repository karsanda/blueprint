import { findLifecycle } from '../terminal/lifecycle'

export function installStatus(): void {
  window.blueprint.onStatusSignal((tabId, signal) => findLifecycle(tabId)?.signal(signal))
}
