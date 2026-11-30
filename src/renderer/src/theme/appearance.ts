import type { DockviewApi } from 'dockview-react'
import { create } from 'zustand'
import type { Appearance } from '../../../shared/api'

/** The Developer's theme choice and the theme it draws in, as main last said: first when the page loaded. */
export const useAppearance = create<Appearance>(
  () => window.blueprint.appearance ?? { choice: 'blueprint', theme: 'blueprint' },
)

/** Draws a document, this page's or a pop-out's, in the current theme. */
export function themeDocument(doc: Document): void {
  doc.documentElement.dataset.theme = useAppearance.getState().theme
}

/**
 * Keeps this page in the Developer's theme: asks main for it, then follows each change. Returns the
 * uninstall.
 */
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
 * Keeps each pop-out window in the theme with its Folder's page: dockview copies the page's styles into a
 * pop-out, but not the theme on its <html>. Installed before the layout loads, so restored pop-outs get it.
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
