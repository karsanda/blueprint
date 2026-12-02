import type { DockviewApi } from 'dockview-react'
import { create } from 'zustand'
import type { Appearance } from '../../../shared/api'

export const useAppearance = create<Appearance>(
  () => window.blueprint.appearance ?? { choice: 'blueprint', theme: 'blueprint' },
)

export function themeDocument(doc: Document): void {
  doc.documentElement.dataset.theme = useAppearance.getState().theme
}

export function installAppearance(): () => void {
  // A change heard before the first answer is newer than it.
  let heard = false
  const off = window.blueprint.onAppearance((a) => {
    heard = true
    useAppearance.setState(a)
  })
  void window.blueprint.getAppearance().then((a) => {
    if (!heard) useAppearance.setState(a)
  })
  themeDocument(document)
  const unsubscribe = useAppearance.subscribe(() => themeDocument(document))
  return () => {
    off()
    unsubscribe()
  }
}

/**
 * dockview copies the page's styles into a pop-out, but not the theme on its <html>. Installed before the
 * layout loads, so restored pop-outs get it.
 */
export function installPopoutAppearance(api: DockviewApi): () => void {
  const all = (): void => {
    for (const p of api.getPopouts()) if (p.window) themeDocument(p.window.document)
  }
  all()
  const added = api.onDidAddPopoutGroup((p) => {
    if (p.window) themeDocument(p.window.document)
  })
  const unsubscribe = useAppearance.subscribe(all)
  return () => {
    added.dispose()
    unsubscribe()
  }
}
