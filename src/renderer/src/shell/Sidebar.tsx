import { useId } from 'react'
import type { FolderEntry, FoldersState } from '../../../shared/api'
import { Light } from '../status/Light'

/** The open Folders in the order they were added, the shown one marked, and Add Folder… at the bottom. */
export function Sidebar({ state, onAdd }: { state: FoldersState | null; onAdd: () => void }) {
  const open = state?.open ?? []
  return (
    <nav aria-label="Folders" className="flex w-[200px] shrink-0 flex-col border-r border-bp-line-faint">
      {open.length > 0 && (
        <>
          <h2 className="px-3.5 pt-3 pb-1.5 text-[11px] font-semibold tracking-[0.13em] text-bp-head uppercase">
            Open
          </h2>
          <ul className="min-h-0 overflow-y-auto">
            {open.map((entry) => (
              <FolderRow key={entry.id} entry={entry} shown={entry.id === state?.shown} />
            ))}
          </ul>
        </>
      )}
      <button
        type="button"
        onClick={onAdd}
        className="mt-auto border-t border-bp-line-faint px-3.5 py-2 text-left text-bp-muted outline-none hover:bg-bp-sel hover:text-bp-ink focus-visible:bg-bp-sel focus-visible:text-bp-ink"
      >
        <span aria-hidden="true">+ </span>Add Folder…
      </button>
    </nav>
  )
}

/** One open Folder: its name, and below it the folder it sits in, so two Folders with one name differ. */
function FolderRow({ entry, shown }: { entry: FolderEntry; shown: boolean }) {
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
        title={entry.folder}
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
