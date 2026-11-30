import { useId } from 'react'
import type { FolderEntry, FoldersState, RecentFolder } from '../../../shared/api'
import { mostUrgent } from '../../../shared/status'
import { Light } from '../status/Light'

const heading = 'px-3.5 pt-3 pb-1.5 text-[11px] font-semibold tracking-[0.13em] text-bp-head uppercase'
const iconButton =
  'px-1.5 text-bp-muted outline-none hover:text-bp-ink focus-visible:bg-bp-sel focus-visible:text-bp-ink'

/**
 * The open Folders in the order they were added, the shown one marked, the recent Folders, and Add Folder…
 * at the bottom. Hidden, it is a thin strip that marks the most urgent status of the Folders not shown.
 */
export function Sidebar({ state, onAdd }: { state: FoldersState | null; onAdd: () => void }) {
  const open = state?.open ?? []
  const recent = state?.recent ?? []
  if (state && !state.sidebar) return <Strip state={state} />
  return (
    <nav aria-label="Folders" className="flex w-[200px] shrink-0 flex-col border-r border-bp-line-faint">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex items-baseline justify-between pr-1.5">
          <h2 className={heading}>Open</h2>
          <button
            type="button"
            aria-label="Hide the sidebar"
            title="Hide the sidebar (Ctrl+Shift+B)"
            onClick={() => window.blueprint.setSidebar(false)}
            className={iconButton}
          >
            <span aria-hidden="true">«</span>
          </button>
        </div>
        {open.length > 0 && (
          <ul aria-label="Open Folders">
            {open.map((entry, at) => (
              <FolderRow key={entry.id} entry={entry} shown={entry.id === state?.shown} number={at + 1} />
            ))}
          </ul>
        )}
        {recent.length > 0 && (
          <>
            <h2 className={`${heading} mt-2`}>Recent</h2>
            <ul aria-label="Recent Folders">
              {recent.map((entry) => (
                <RecentRow key={entry.folder} entry={entry} />
              ))}
            </ul>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={onAdd}
        title="Add Folder (Ctrl+Shift+O)"
        className="border-t border-bp-line-faint px-3.5 py-2 text-left text-bp-muted outline-none hover:bg-bp-sel hover:text-bp-ink focus-visible:bg-bp-sel focus-visible:text-bp-ink"
      >
        <span aria-hidden="true">+ </span>Add Folder…
      </button>
    </nav>
  )
}

/** The hidden sidebar: ☰ shows it again, and a light marks the most urgent Folder the window does not show. */
function Strip({ state }: { state: FoldersState }) {
  const others = mostUrgent(state.open.filter((f) => f.id !== state.shown).map((f) => f.status ?? undefined))
  return (
    <nav
      aria-label="Folders"
      data-strip
      className="flex w-[20px] shrink-0 flex-col items-center gap-2 border-r border-bp-line-faint pt-2"
    >
      <button
        type="button"
        aria-label="Show the sidebar"
        title="Show the sidebar (Ctrl+Shift+B)"
        onClick={() => window.blueprint.setSidebar(true)}
        className="text-bp-muted outline-none hover:text-bp-ink focus-visible:bg-bp-sel focus-visible:text-bp-ink"
      >
        <span aria-hidden="true">☰</span>
      </button>
      {others && (
        <span title="The most urgent Folder not shown" className="bp-strip-light flex">
          <Light status={others} />
        </span>
      )}
    </nav>
  )
}

/** One open Folder: its name, and below it the folder it sits in, so two Folders with one name differ. */
function FolderRow({ entry, shown, number }: { entry: FolderEntry; shown: boolean; number: number }) {
  const parentId = useId()
  const lightId = useId()
  return (
    <li
      data-folder={entry.id}
      className={`group relative border-l-2 ${shown ? 'border-bp-line bg-bp-sel' : 'border-transparent hover:bg-bp-sel'}`}
    >
      <button
        type="button"
        aria-label={entry.name}
        aria-describedby={entry.status ? `${lightId} ${parentId}` : parentId}
        aria-current={shown ? 'true' : undefined}
        title={number <= 9 ? `${entry.folder} (Ctrl+Shift+${number})` : entry.folder}
        onClick={() => window.blueprint.showFolder(entry.id)}
        className="block w-full px-3 py-1.5 text-left outline-none focus-visible:bg-bp-sel"
      >
        <span className={`flex items-center ${shown ? 'text-bp-head' : 'text-bp-ink'}`}>
          {entry.status && <Light id={lightId} status={entry.status} />}
          <span className="truncate">{entry.name}</span>
        </span>
        <span id={parentId} className="block truncate font-mono text-[11px] text-bp-muted">
          {entry.parent}
        </span>
      </button>
      <button
        type="button"
        aria-label={`Close ${entry.name}`}
        title={`Close ${entry.name}`}
        onClick={() => window.blueprint.closeFolder(entry.id)}
        className="absolute top-1.5 right-2 px-1.5 text-bp-muted opacity-0 outline-none group-hover:opacity-100 hover:text-bp-ink focus-visible:opacity-100 focus-visible:text-bp-ink"
      >
        <span aria-hidden="true">×</span>
      </button>
    </li>
  )
}

/** A recent Folder: a click opens it again; × takes it out of the list. */
export function RecentRow({ entry }: { entry: RecentFolder }) {
  const parentId = useId()
  return (
    <li data-recent={entry.folder} className="group relative border-l-2 border-transparent hover:bg-bp-sel">
      <button
        type="button"
        aria-label={entry.name}
        aria-describedby={parentId}
        title={entry.folder}
        onClick={() => window.blueprint.openRecent(entry.folder)}
        className="block w-full px-3 py-1.5 text-left text-bp-muted outline-none hover:text-bp-ink focus-visible:bg-bp-sel focus-visible:text-bp-ink"
      >
        <span className="block truncate">{entry.name}</span>
        <span id={parentId} className="block truncate font-mono text-[11px]">
          {entry.parent}
        </span>
      </button>
      <button
        type="button"
        aria-label={`Remove ${entry.name} from the recent Folders`}
        title="Remove from the recent Folders"
        onClick={() => window.blueprint.forgetRecent(entry.folder)}
        className="absolute top-1.5 right-2 px-1.5 text-bp-muted opacity-0 outline-none group-hover:opacity-100 hover:text-bp-ink focus-visible:opacity-100 focus-visible:text-bp-ink"
      >
        <span aria-hidden="true">×</span>
      </button>
    </li>
  )
}
