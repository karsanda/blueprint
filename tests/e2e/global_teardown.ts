import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/** How long launches took to end after Blueprint's quit, for #74: CI keeps no logs of a run that passes. */
function quitSummary(root: string): string | undefined {
  const file = join(root, 'quits.tsv')
  if (!existsSync(file)) return undefined
  const quits = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => {
      const [ms, how] = line.split('\t')
      return { ms: Number(ms), killed: how === 'killed' }
    })
  const ms = quits.map((q) => q.ms).toSorted((a, b) => a - b)
  const at = (share: number): number => ms[Math.min(ms.length - 1, Math.floor(ms.length * share))]
  const over = (limit: number): number => ms.filter((m) => m > limit).length
  return (
    `Quit to exit (#74): ${ms.length} quits, median ${at(0.5)} ms, 90th ${at(0.9)} ms, ` +
    `over 1 s ${over(1000)}, over 2 s ${over(2000)}, killed ${quits.filter((q) => q.killed).length}`
  )
}

/** Apps that tests left running, found when the next test in their worker launched one (#74). */
function leakSummary(root: string): string | undefined {
  const file = join(root, 'leaks.tsv')
  if (!existsSync(file)) return 'Apps left running (#74): none'
  const titles = readFileSync(file, 'utf8').trim().split('\n')
  const counts = new Map<string, number>()
  for (const title of titles) counts.set(title, (counts.get(title) ?? 0) + 1)
  return [
    `Apps left running (#74): ${titles.length}`,
    ...[...counts].map(([title, count]) => `  ${count} × ${title}`),
  ].join('\n')
}

export default function globalTeardown(): void {
  const root = process.env.BLUEPRINT_E2E_ROOT
  if (!root) return
  const summary = quitSummary(root)
  if (summary) console.log(summary)
  const leaks = leakSummary(root)
  if (leaks) console.log(leaks)
  rmSync(root, { recursive: true, force: true })
}
