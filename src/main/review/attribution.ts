import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { Overlap } from '../../shared/api'

/** Claude Code's prompts for an ended background command or a subagent's hand-back. They start no turn. */
export function isClaudeCodesOwnPrompt(prompt: string): boolean {
  return prompt.startsWith('<task-notification>') || prompt.startsWith('<agent-message')
}

export function pathInFolder(folder: string, file: string): string | null {
  const rel = relative(resolve(folder), resolve(folder, file))
  if (rel === '' || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return null
  return rel.split(sep).join('/')
}

export class TouchLog {
  private seq = 0
  private readonly byPath = new Map<string, { tabId: string; seq: number }[]>()
  private readonly lastByTab = new Map<string, Map<string, number>>()
  private readonly cleared = new Map<string, number>()

  touch(path: string, tabId: string): void {
    const seq = ++this.seq
    const list = this.byPath.get(path)
    if (list) list.push({ tabId, seq })
    else this.byPath.set(path, [{ tabId, seq }])
    let last = this.lastByTab.get(tabId)
    if (!last) this.lastByTab.set(tabId, (last = new Map()))
    last.set(path, seq)
  }

  touchAll(paths: string[], tabId: string): void {
    for (const path of paths) this.touch(path, tabId)
  }

  mark(): number {
    return this.seq
  }

  pathsBy(tabId: string, since: number): string[] {
    return [...(this.lastByTab.get(tabId) ?? [])]
      .filter(([, seq]) => seq > since)
      .toSorted((a, b) => a[1] - b[1])
      .map(([path]) => path)
  }

  by(path: string, since: number): string[] {
    const tabs: string[] = []
    for (const t of this.byPath.get(path) ?? []) {
      if (t.seq > since && !tabs.includes(t.tabId)) tabs.push(t.tabId)
    }
    return tabs
  }

  clearOverlaps(tabId: string, others: string[]): void {
    for (const other of others) this.cleared.set(pairKey(tabId, other), this.seq)
  }

  overlaps(open: { tabId: string; since: number }[]): Overlap[] {
    const touched = open.map(({ tabId, since }) => {
      const paths = new Map<string, number>()
      for (const [path, seq] of this.lastByTab.get(tabId) ?? []) if (seq > since) paths.set(path, seq)
      return { tabId, paths }
    })
    const result: Overlap[] = []
    for (const a of touched) {
      const others: string[] = []
      const paths = new Set<string>()
      for (const b of touched) {
        if (b.tabId === a.tabId) continue
        const cleared = this.cleared.get(pairKey(a.tabId, b.tabId)) ?? 0
        let any = false
        for (const [p, seqA] of a.paths) {
          const seqB = b.paths.get(p)
          if (seqB === undefined || Math.max(seqA, seqB) <= cleared) continue
          any = true
          paths.add(p)
        }
        if (any) others.push(b.tabId)
      }
      if (others.length > 0) result.push({ tabId: a.tabId, others, paths: [...paths].toSorted() })
    }
    return result
  }
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`
}
