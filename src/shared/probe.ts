/** What e2e tests can read from the renderer. It exists only when BLUEPRINT_E2E=1. */
export interface TerminalProbe {
  /** The active buffer's lines, right-trimmed, joined with newlines; a wrapped line joins the one before it. */
  text(tabId: string): string
  size(tabId: string): { cols: number; rows: number } | null
  /** The background of the terminal's colour theme, or null when the tab has no terminal. */
  background(tabId: string): string | null
  /** How many frames the terminal drew since the first call for it, which starts the count at 0. */
  renders(tabId: string): number
  focus(tabId: string): void
  selectAll(tabId: string): void
}
