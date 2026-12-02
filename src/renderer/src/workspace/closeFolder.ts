import type { DockviewApi } from 'dockview-react'
import { create } from 'zustand'
import { folderLabel } from '../../../shared/folders'
import { type BusyReason, findLifecycle } from '../terminal/lifecycle'

/** A Claude or shell tab that works, by its title, and why closing its Folder asks first. */
export interface Busy {
  name: string
  reason: BusyReason
}

/** One line per busy tab, for the Folder's close question. */
export function folderCloseLines(busy: Busy[]): string[] {
  return busy.map(({ name, reason }) => {
    if (reason.kind === 'program') return `${name} is still running ${reason.program}.`
    return reason.kind === 'waiting' ? `${name} is waiting for your answer.` : `${name} is still working.`
  })
}

/** The Folder's close question while it is open: the Folder's name and a line per busy tab. */
export const useFolderClose = create<{ request: { name: string; lines: string[] } | null }>(() => ({
  request: null,
}))

export const dismissFolderClose = () => useFolderClose.setState({ request: null })

/** Answers main's close request: confirms at once when nothing works, else shows the Folder and asks. */
export function installFolderClosing(api: DockviewApi): () => void {
  let asking = 0
  return window.blueprint.onCloseFolderRequest(() => {
    const ask = ++asking
    void (async () => {
      const busy: Busy[] = []
      for (const panel of api.panels) {
        const life = findLifecycle(panel.id)
        if (!life) continue
        const reason = await life.busy().catch(() => null)
        if (reason) busy.push({ name: panel.title ?? panel.id, reason })
      }
      // A newer request answers instead.
      if (ask !== asking) return
      if (busy.length === 0) {
        window.blueprint.confirmCloseFolder()
        return
      }
      const folder = await window.blueprint.getFolder()
      window.blueprint.showThisFolder()
      useFolderClose.setState({
        request: { name: folderLabel(folder.folder ?? '', '').name, lines: folderCloseLines(busy) },
      })
    })()
  })
}
