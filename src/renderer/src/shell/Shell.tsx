import { Settings as SettingsIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FoldersState } from '../../../shared/api'
import { folderKeyAction } from '../terminal/keys'
import { OpenFolder } from './OpenFolder'
import { Settings } from './Settings'
import { Sidebar } from './Sidebar'

/** The folder picker, then the picked Folder opens and shows. */
const addFolder = (): void => void window.blueprint.addFolder()

const closeSettings = (): void => window.blueprint.setSettingsOpen(false)

/**
 * The window's own page: the header, and below it the sidebar and the Folder area, where main lays the shown
 * Folder's page. With no Folder open, the area holds the start screen.
 */
export function Shell() {
  const [state, setState] = useState<FoldersState | null>(null)
  const area = useRef<HTMLElement>(null)

  useEffect(() => {
    const off = window.blueprint.onFolders(setState)
    void window.blueprint.getFolders().then(setState)
    return off
  }, [])

  const settingsOpen = state?.settings ?? false
  // The Folder keys act here too, as on the start screen, unless a dialog or a menu is open. Escape closes
  // Settings.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (settingsOpen && e.key === 'Escape' && !e.isComposing) {
        e.preventDefault()
        closeSettings()
        return
      }
      const action = folderKeyAction(e)
      if (!action || document.querySelector('[role="dialog"], [role="menu"]')) return
      e.preventDefault()
      e.stopPropagation()
      window.blueprint.runFolderKey(action)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [settingsOpen])

  // Main sizes every Folder view to the area, so it follows every layout change.
  useEffect(() => {
    const el = area.current
    if (!el) return undefined
    const observer = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      window.blueprint.setFolderArea({
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.round(r.width),
        height: Math.round(r.height),
      })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const shown = state?.open.find((f) => f.id === state.shown)
  return (
    <div className="bp-grid flex h-full flex-col">
      <header className="mx-3.5 flex items-baseline gap-4 border-b border-bp-line-faint px-0.5 py-2 text-bp-chrome">
        <span className="text-[13px] font-semibold tracking-[0.2em]">BLUEPRINT</span>
        {shown && <span className="truncate font-mono text-[11.5px] text-bp-muted">{shown.folder}</span>}
        <button
          type="button"
          aria-label="Settings"
          aria-pressed={settingsOpen}
          title="Settings"
          onClick={() => window.blueprint.setSettingsOpen(!settingsOpen)}
          className="ml-auto self-center p-1 text-bp-muted outline-none hover:text-bp-ink focus-visible:bg-bp-sel focus-visible:text-bp-ink aria-pressed:text-bp-head"
        >
          <SettingsIcon aria-hidden="true" className="size-4" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1">
        <Sidebar state={state} onAdd={addFolder} />
        <main ref={area} data-folder-area className="min-w-0 flex-1">
          {settingsOpen ? (
            <Settings onClose={closeSettings} />
          ) : (
            state &&
            state.open.length === 0 && (
              <OpenFolder problem={state.problem} recent={state.recent} onPick={addFolder} />
            )
          )}
        </main>
      </div>
    </div>
  )
}
