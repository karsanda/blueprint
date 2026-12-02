import type { SavedConversation, TerminalKind } from '../../../shared/api'

/**
 * What a terminal tab is: its id (`claude-<n>` or `shell-<n>`) and number, its title, the dockview panel
 * that holds it, and that panel's parameters. Opening a tab, the default layout, restoring a saved layout and
 * saving a conversation all use these, so what one makes the others accept.
 */

/** The dockview component that shows a terminal. */
export const TERMINAL_COMPONENT = 'terminal'

/** A terminal panel's parameters, which the saved layout keeps. */
export interface TerminalParams {
  kind: TerminalKind
  /** A Claude tab's conversation, for resuming it when the Folder reopens. */
  conversation?: SavedConversation
}

/** A terminal tab's panel, as dockview's `addPanel` takes it, less where it goes. */
export interface TerminalPanelSpec {
  id: string
  component: typeof TERMINAL_COMPONENT
  title: string
  params: TerminalParams
  /** A hidden terminal keeps its view, and its program's output keeps drawing into it. */
  renderer: 'always'
}

const TERMINAL_TAB = /^(claude|shell)-(\d+)$/
const TITLE: Record<TerminalKind, string> = { claude: 'Claude', shell: 'Shell' }

/** The kind of terminal a tab id names: `claude-<n>` or `shell-<n>`; undefined for any other tab. */
export function tabKind(id: string): TerminalKind | undefined {
  const kind = TERMINAL_TAB.exec(id)?.[1]
  return kind === 'claude' || kind === 'shell' ? kind : undefined
}

export function isClaudeTab(id: string): boolean {
  return tabKind(id) === 'claude'
}

export function isShellTab(id: string): boolean {
  return tabKind(id) === 'shell'
}

/** A terminal tab's number, or 0 for a tab of another kind. */
function numberOf(kind: TerminalKind, id: string): number {
  const match = TERMINAL_TAB.exec(id)
  return match?.[1] === kind ? Number(match[2]) : 0
}

/** The panel of the `n`th terminal of a kind. The first is called by its kind alone; later ones by number. */
export function terminalPanel(kind: TerminalKind, n: number): TerminalPanelSpec {
  return {
    id: `${kind}-${n}`,
    component: TERMINAL_COMPONENT,
    title: n === 1 ? TITLE[kind] : `${TITLE[kind]} ${n}`,
    params: { kind },
    renderer: 'always',
  }
}

/** Whether a restored panel is the terminal its id names: a terminal panel of that kind. */
export function isTerminalPanel(panel: { id: string; component: string; params?: unknown }): boolean {
  const kind = tabKind(panel.id)
  const params: unknown = panel.params
  return (
    kind !== undefined &&
    panel.component === TERMINAL_COMPONENT &&
    typeof params === 'object' &&
    params !== null &&
    'kind' in params &&
    params.kind === kind
  )
}

/** The parameters that save a Claude tab's conversation, or forget it for a new one. */
export function conversationParams(conversation: SavedConversation | null): Partial<TerminalParams> {
  // dockview deletes a parameter set to undefined.
  return { conversation: conversation ?? undefined }
}

/**
 * Numbers new terminal tabs. A new tab of a kind takes one number past the highest open tab of that kind and
 * past every number of that kind this run used, so a closed tab's number is never reissued.
 */
export class TabNumbers {
  private readonly highest: Record<TerminalKind, number> = { claude: 0, shell: 0 }

  /** The panel of a new terminal of `kind`, beside the tabs open now; its number counts as used. */
  next(kind: TerminalKind, openIds: string[]): TerminalPanelSpec {
    const n = Math.max(this.highest[kind], ...openIds.map((id) => numberOf(kind, id))) + 1
    const panel = terminalPanel(kind, n)
    this.used(panel.id)
    return panel
  }

  /** Counts a tab's number as used, as when it closes. */
  used(id: string): void {
    const kind = tabKind(id)
    if (kind) this.highest[kind] = Math.max(this.highest[kind], numberOf(kind, id))
  }
}
