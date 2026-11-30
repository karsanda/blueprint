import { type BrowserWindow, shell, type WebContents } from 'electron'
import { isPopoutUrl } from './protocol'

/**
 * Keeps a page on Blueprint's page: a page it navigated to would get the terminal API. It navigates only
 * where `mayNavigate` allows. Links (such as OSC 8 links in terminal output) open in the Developer's browser
 * instead, and no window opens unless `mayOpen` allows its URL.
 */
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

/** Keeps a page where it is: it navigates nowhere, and opens a window only where `mayOpen` allows. */
export function guardPage(contents: WebContents, mayOpen: (url: string) => boolean): void {
  guard(contents, mayOpen, () => false)
}

/**
 * Allows only the pop-out page beside it, loaded once, and reports each pop-out window. A pop-out window
 * opens on `background`, the colour theme's, so it never shows another colour first.
 */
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
