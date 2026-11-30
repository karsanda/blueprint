import type { RecentFolder } from '../../../shared/api'
import { Button } from '@/components/ui/button'

/** The start screen: Open Folder, and the recent Folders to open again with a click. */
export function OpenFolder({
  problem,
  recent,
  onPick,
}: {
  problem?: string
  recent: RecentFolder[]
  onPick: () => void
}) {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="flex w-[420px] flex-col gap-3 border border-bp-line-soft bg-bp-sheet p-5 outline outline-offset-[3px] outline-bp-line-faint">
        <h1 className="text-[11px] font-semibold tracking-[0.13em] text-bp-head uppercase">Open a Folder</h1>
        <p className="text-bp-muted">
          Blueprint works on one project Folder. Claude sessions and shells start there.
        </p>
        {problem && <p className="font-mono text-[12px] text-bp-wait">{problem}</p>}
        <Button className="self-start" onClick={onPick}>
          Open Folder
        </Button>
        {recent.length > 0 && (
          <section aria-labelledby="bp-start-recent" className="mt-2 flex flex-col">
            <h2
              id="bp-start-recent"
              className="pb-1.5 text-[11px] font-semibold tracking-[0.13em] text-bp-head uppercase"
            >
              Recent
            </h2>
            <ul className="flex flex-col">
              {recent.map((entry) => (
                <li key={entry.folder}>
                  <button
                    type="button"
                    title={entry.folder}
                    onClick={() => window.blueprint.openRecent(entry.folder)}
                    className="flex w-full items-baseline gap-3 px-1 py-1 text-left outline-none hover:bg-bp-sel focus-visible:bg-bp-sel"
                  >
                    <span className="shrink-0 text-bp-ink">{entry.name}</span>
                    <span className="truncate font-mono text-[11px] text-bp-muted">{entry.parent}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
