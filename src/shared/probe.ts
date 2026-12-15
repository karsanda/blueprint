export interface TerminalProbe {
  /** Right-trimmed lines; a wrapped line joins the one before it. */
  text(tabId: string): string
  size(tabId: string): { cols: number; rows: number } | null
  background(tabId: string): string | null
  /** The terminal's colours by name, such as foreground, background, red and brightWhite. */
  palette(tabId: string): Record<string, string> | null
  /** Frames drawn since the first call for this tab, which returns 0. */
  renders(tabId: string): number
  focus(tabId: string): void
  selectAll(tabId: string): void
}
