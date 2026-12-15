export interface TerminalProbe {
  /** Right-trimmed lines; a wrapped line joins the one before it. */
  text(tabId: string): string
  size(tabId: string): { cols: number; rows: number } | null
  background(tabId: string): string | null
  /** The terminal's colours by name, such as foreground, background, red and brightWhite. */
  palette(tabId: string): Record<string, string> | null
  /** Frames drawn since the first call for this tab, which returns 0. */
  renders(tabId: string): number
  /** The top row shown, counted from the oldest kept, and the height of a row in CSS pixels. */
  scroll(tabId: string): { top: number; rowHeight: number } | null
  /** The selected text and the row it starts on, counted from the oldest kept; null when nothing is selected. */
  selection(tabId: string): { text: string; row: number } | null
  focus(tabId: string): void
  selectAll(tabId: string): void
}
