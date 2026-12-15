import type { TerminalProbe } from '../../../shared/probe'
import { findSession } from './session'

const term = (tabId: string) => findSession(tabId)?.term

const drawn = new WeakMap<object, { count: number }>()

export function installProbe(): void {
  if (!window.blueprint.e2e) return
  const probe: TerminalProbe = {
    text(tabId) {
      const buffer = term(tabId)?.buffer.active
      if (!buffer) return ''
      // Wrapped lines are joined and trimmed only after: a line may wrap at a space.
      const lines: string[] = []
      for (let i = 0; i < buffer.length; i++) {
        const line = buffer.getLine(i)
        const text = line?.translateToString(false) ?? ''
        if (line?.isWrapped && lines.length > 0) lines[lines.length - 1] = `${lines.at(-1) ?? ''}${text}`
        else lines.push(text)
      }
      return lines.map((l) => l.trimEnd()).join('\n')
    },
    size(tabId) {
      const t = term(tabId)
      return t ? { cols: t.cols, rows: t.rows } : null
    },
    background(tabId) {
      return term(tabId)?.options.theme?.background ?? null
    },
    palette(tabId) {
      const theme = term(tabId)?.options.theme
      if (!theme) return null
      return Object.fromEntries(
        Object.entries(theme).filter((e): e is [string, string] => typeof e[1] === 'string'),
      )
    },
    renders(tabId) {
      const t = term(tabId)
      if (!t) return 0
      let counter = drawn.get(t)
      if (!counter) {
        const fresh = { count: 0 }
        t.onRender(() => fresh.count++)
        drawn.set(t, fresh)
        counter = fresh
      }
      return counter.count
    },
    scroll(tabId) {
      const t = term(tabId)
      const screen = t?.element?.querySelector('.xterm-screen')
      if (!t || !screen) return null
      return { top: t.buffer.active.viewportY, rowHeight: screen.clientHeight / t.rows }
    },
    selection(tabId) {
      const t = term(tabId)
      const position = t?.getSelectionPosition()
      if (!t || !position) return null
      return { text: t.getSelection(), row: position.start.y }
    },
    focus: (tabId) => term(tabId)?.focus(),
    selectAll: (tabId) => term(tabId)?.selectAll(),
  }
  window.blueprintProbe = probe
}
