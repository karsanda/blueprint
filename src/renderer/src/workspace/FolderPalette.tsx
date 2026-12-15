import { useEffect, useState } from 'react'
import { paletteEntries, runAppAction, type ActionId } from '../shell/actions'
import { Palette } from '../shell/Palette'
import { findSession } from '../terminal/session'
import { runWorkspaceAction } from './commands'
import { closePalette, type PaletteOpen, usePalette } from './palette'

function runInFolder(open: PaletteOpen, id: ActionId): void {
  if (runAppAction(id, open.api.activePanel?.id ?? null)) return
  if (id === 'new-claude' || id === 'new-shell') {
    runWorkspaceAction(open.api, { kind: 'new', tab: id === 'new-claude' ? 'claude' : 'shell' }, open.group)
  } else if (id === 'zoom') runWorkspaceAction(open.api, { kind: 'zoom' }, open.group)
  else if (id === 'find' && open.terminal) findSession(open.terminal)?.openFind()
}

/** The palette in a Folder's page, with the pane actions too. */
export function FolderPalette() {
  const open = usePalette((s) => s.open)
  const [folders, setFolders] = useState<{ name: string }[]>([])
  useEffect(() => {
    if (open) void window.blueprint.getFolders().then((state) => setFolders(state.open))
  }, [open])
  // Kept while it closes, so the action still knows where it was opened.
  const [last, setLast] = useState<PaletteOpen | null>(null)
  if (open && open !== last) setLast(open)
  const from = open ?? last
  const entries = paletteEntries({
    platform: window.blueprint.platform,
    inFolder: true,
    terminal: from?.terminal != null,
    folders,
  })
  return (
    <Palette
      open={open !== null}
      entries={entries}
      container={from?.win.document.body}
      returnTo={from?.returnTo}
      onClose={closePalette}
      onRun={(id) => {
        if (from) runInFolder(from, id)
      }}
    />
  )
}
