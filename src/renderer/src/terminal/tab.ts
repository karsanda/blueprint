import type { SavedConversation, TerminalKind } from '../../../shared/api'

export const TERMINAL_COMPONENT = 'terminal'

export interface TerminalParams {
  kind: TerminalKind
  conversation?: SavedConversation
}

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

function numberOf(kind: TerminalKind, id: string): number {
  const match = TERMINAL_TAB.exec(id)
  return match?.[1] === kind ? Number(match[2]) : 0
}

export function terminalPanel(kind: TerminalKind, n: number): TerminalPanelSpec {
  return {
    id: `${kind}-${n}`,
    component: TERMINAL_COMPONENT,
    title: n === 1 ? TITLE[kind] : `${TITLE[kind]} ${n}`,
    params: { kind },
    renderer: 'always',
  }
}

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

export function conversationParams(conversation: SavedConversation | null): Partial<TerminalParams> {
  // dockview deletes a parameter set to undefined.
  return { conversation: conversation ?? undefined }
}

export class TabNumbers {
  private readonly highest: Record<TerminalKind, number> = { claude: 0, shell: 0 }

  next(kind: TerminalKind, openIds: string[]): TerminalPanelSpec {
    const n = Math.max(this.highest[kind], ...openIds.map((id) => numberOf(kind, id))) + 1
    const panel = terminalPanel(kind, n)
    this.used(panel.id)
    return panel
  }

  used(id: string): void {
    const kind = tabKind(id)
    if (kind) this.highest[kind] = Math.max(this.highest[kind], numberOf(kind, id))
  }
}
