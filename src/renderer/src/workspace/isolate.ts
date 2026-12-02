import type { DockviewApi } from 'dockview-react'

function cut(win: Window | null): void {
  if (win) win.opener = null
}

/**
 * Without `opener`, script in a pop-out's page cannot reach the main window's API. Installed before the
 * layout loads, so restored pop-outs are cut too.
 */
export function installPopoutIsolation(api: DockviewApi): void {
  for (const p of api.getPopouts()) cut(p.window)
  api.onDidAddPopoutGroup((p) => cut(p.window))
}
