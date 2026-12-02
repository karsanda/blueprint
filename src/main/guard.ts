import { type BrowserWindow, shell, type WebContents } from 'electron'
import { isPopoutUrl } from './protocol'

/** A page the window navigated to would get the terminal API, so links open in the Developer's browser. */
function guard(
  contents: WebContents,
  mayOpen: (url: string) => boolean,
  mayNavigate: (url: string) => boolean,
  background: () => string = () => '#163b6a',
): void {
  contents.on('will-navigate', (event) => {
    if (!mayNavigate(event.url)) event.preventDefault()
  })
  contents.setWindowOpenHandler(({ url }) => {
    if (mayOpen(url))
      return { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: background() } }
    if (isWebUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
}

export function guardPage(contents: WebContents, mayOpen: (url: string) => boolean): void {
  guard(contents, mayOpen, () => false)
}

/** A pop-out opens on the theme's `background`, so it never shows another colour first. */
export function guardFolderPage(
  contents: WebContents,
  background: () => string,
  onPopout: (child: BrowserWindow) => void,
): void {
  guard(
    contents,
    (url) => isPopoutUrl(url, contents.getURL()),
    () => false,
    background,
  )
  // A pop-out window loads its own page once, and nothing after it.
  contents.on('did-create-window', (child, { url: page }) => {
    let loaded = false
    guard(
      child.webContents,
      () => false,
      (url) => {
        if (loaded || url !== page) return false
        loaded = true
        return true
      },
    )
    onPopout(child)
  })
}

function isWebUrl(url: string): boolean {
  try {
    const { protocol: scheme } = new URL(url)
    return scheme === 'https:' || scheme === 'http:'
  } catch {
    return false
  }
}
