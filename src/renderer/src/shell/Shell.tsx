import { Settings as SettingsIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FoldersState } from '../../../shared/api'
import { folderKeyAction, paletteKey } from '../terminal/keys'
import { paletteEntries, runAppAction } from './actions'
import { OpenFolder } from './OpenFolder'
import { Palette } from './Palette'
import { Settings } from './Settings'
import { Sidebar } from './Sidebar'

const addFolder = (): void => void window.blueprint.addFolder()

const closeSettings = (): void => window.blueprint.setSettingsOpen(false)

export function Shell() {
  const [state, setState] = useState<FoldersState | null>(null)
  const area = useRef<HTMLElement>(null)

  useEffect(() => {
    const off = window.blueprint.onFolders(setState)
    void window.blueprint.getFolders().then(setState)
    return off
  }, [])

  const settingsOpen = state?.settings ?? false
  const folderShows = !settingsOpen && (state?.shown ?? null) !== null
  const [palette, setPalette] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const overlay = document.querySelector('[role="dialog"], [role="menu"]')
      if (settingsOpen && e.key === 'Escape' && !e.isComposing && !overlay) {
        e.preventDefault()
        closeSettings()
        return
      }
      if (paletteKey(e, window.blueprint.platform === 'darwin') && !overlay) {
        e.preventDefault()
        e.stopPropagation()
        // A shown Folder's page lies over this one, so the palette opens there.
        if (folderShows) window.blueprint.runFolderKey({ kind: 'palette' })
        else setPalette(true)
        return
      }
      const action = folderKeyAction(e)
      if (!action || overlay) return
      e.preventDefault()
      e.stopPropagation()
      window.blueprint.runFolderKey(action)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [settingsOpen, folderShows])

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
      <Palette
        open={palette}
        entries={paletteEntries({
          platform: window.blueprint.platform,
          inFolder: false,
          terminal: false,
          folders: state?.open ?? [],
        })}
        onClose={() => setPalette(false)}
        onRun={(id) => runAppAction(id, null)}
      />
    </div>
  )
}
