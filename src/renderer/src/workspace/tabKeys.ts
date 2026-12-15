/** A key, as a terminal tab's handler reads it. */
export interface TabKey {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing: boolean
}

/**
 * What a key typed onto a just-clicked terminal tab sends to its terminal, or undefined to leave the key to the
 * tab (#138). A clicked tab holds the keyboard until its terminal shows, a frame later, and a busy Mac took 130 ms.
 * Dockview's own tab keys would act meanwhile: Backspace and Delete close the tab, Space and Enter activate it.
 */
export function tabKeyData(e: TabKey): string | undefined {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return undefined
  if (e.key.length === 1) return e.key
  switch (e.key) {
    case 'Enter':
      return '\r'
    case 'Backspace':
      return '\x7f'
    case 'Delete':
      return '\x1b[3~'
    default:
      return undefined
  }
}

let release: (() => void) | undefined

/**
 * From a mouse press on a terminal's tab until the keyboard leaves that tab, the keys `tabKeyData` reads go to
 * the terminal. A tab reached from the keyboard keeps dockview's tab keys.
 */
export function holdTabKeys(tab: HTMLElement, send: (data: string) => void): void {
  release?.()
  const doc = tab.ownerDocument
  const onKey = (e: KeyboardEvent): void => {
    if (e.target !== tab) return
    const data = tabKeyData(e)
    if (data === undefined) return
    e.preventDefault()
    e.stopPropagation()
    send(data)
  }
  const onFocus = (e: FocusEvent): void => {
    if (e.target !== tab) done()
  }
  const done = (): void => {
    doc.removeEventListener('keydown', onKey, true)
    doc.removeEventListener('focusin', onFocus, true)
    if (release === done) release = undefined
  }
  doc.addEventListener('keydown', onKey, true)
  doc.addEventListener('focusin', onFocus, true)
  release = done
}
