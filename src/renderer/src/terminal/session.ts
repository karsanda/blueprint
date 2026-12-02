import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { LigaturesAddon } from '@xterm/addon-ligatures'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import type { TerminalKind } from '../../../shared/api'
import { useAppearance } from '../theme/appearance'
import { XTERM_THEMES } from '../theme/xterm'
import { TERMINAL_FONT_SIZE, TERMINAL_LINE_HEIGHT } from '../theme/sizes'
import { terminalKeyAction } from './keys'
import type { TabLifecycle, TabView } from './lifecycle'

const NAVIGATION_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
])

/**
 * One tab's terminal view: xterm.js, fitted to its pane, drawn with WebGL while it shows. Its program's
 * lifecycle is the tab's `TabLifecycle`, which the view tells about keys and screen output. A view lives
 * outside React, so remounting a panel (or React StrictMode) keeps the same terminal.
 */
export class TerminalSession implements TabView {
  readonly tabId: string
  readonly kind: TerminalKind
  readonly term: Terminal
  private readonly fitAddon = new FitAddon()
  private opened = false
  private disposed = false
  private observer: ResizeObserver | null = null
  private host: HTMLElement | null = null
  private frame = 0
  private readonly offs: (() => void)[] = []
  private webgl: WebglAddon | undefined
  /** Set once WebGL2 turned out to be missing, so showing the tab again does not try it once more. */
  private noWebgl = false
  private visible = true
  private screenTimer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly life: TabLifecycle) {
    const { tabId, kind } = life
    this.tabId = tabId
    this.kind = kind
    this.term = new Terminal({
      fontFamily: '"Cascadia Code Variable", monospace',
      fontSize: TERMINAL_FONT_SIZE,
      lineHeight: TERMINAL_LINE_HEIGHT,
      scrollback: 10_000,
      allowProposedApi: true,
      theme: XTERM_THEMES[useAppearance.getState().theme],
      // On macOS Option acts as Alt, so the shell's Alt bindings (fzf's Alt+C) work as on Ubuntu.
      macOptionIsMeta: window.blueprint.platform === 'darwin',
    })
    this.term.loadAddon(this.fitAddon)
    this.term.attachCustomKeyEventHandler((e) => {
      const action = terminalKeyAction(e)
      if (action === 'copy') {
        const selection = this.term.getSelection()
        if (selection) window.blueprint.writeClipboard(selection)
      }
      // On Linux, paste is Chromium's own Ctrl+Shift+V and Shift+Insert: its paste event reaches xterm,
      // which adds bracketed-paste marks when the program asks. Handling it here would paste twice there.
      // Chromium does not paste on them on macOS, so Blueprint pastes there itself, through xterm.
      if (action === 'paste' && window.blueprint.platform === 'darwin') {
        void window.blueprint.readClipboard().then((text) => this.term.paste(text))
      }
      return action === null
    })
    // onKey, not onData: onData also carries focus reports, mouse reports and the terminal's answers.
    if (kind === 'claude') {
      this.term.onKey(({ domEvent }) => {
        // These keys move through a prompt's options without answering it.
        if (!NAVIGATION_KEYS.has(domEvent.key)) life.typed()
      })
      this.term.onWriteParsed(() => this.scheduleScreenCheck())
    }
    this.term.onData((data) => window.blueprint.write(tabId, data))
    this.term.onResize(({ cols, rows }) => window.blueprint.resize(tabId, cols, rows))
    this.offs.push(
      window.blueprint.onData(tabId, (data) => this.term.write(data)),
      // A new colour theme recolours the terminal at once; its program draws nothing again.
      useAppearance.subscribe((a, before) => {
        if (a.theme !== before.theme) this.term.options.theme = XTERM_THEMES[a.theme]
      }),
    )
  }

  /** Shows the terminal in `el`; the lifecycle starts its program the first time. */
  attach(el: HTMLElement): void {
    this.host = el
    if (!this.opened) {
      this.openInMainWindow(el)
      this.loadRenderers()
      this.opened = true
    } else if (this.term.element && this.term.element.parentElement !== el) {
      el.append(this.term.element)
    }
    this.observer?.disconnect()
    this.observer = new ResizeObserver(() => this.scheduleFit())
    this.observer.observe(el)
    this.life.attach(this)
  }

  detach(): void {
    this.observer?.disconnect()
    this.observer = null
  }

  /** Ends the view for good: the tab's lifecycle closes it. */
  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    clearTimeout(this.screenTimer)
    this.detach()
    for (const off of this.offs) off()
    this.term.dispose()
    sessions.delete(this.tabId)
  }

  fit(): { cols: number; rows: number } {
    this.fitToHost()
    return this.size()
  }

  size(): { cols: number; rows: number } {
    return { cols: this.term.cols, rows: this.term.rows }
  }

  newLine(): void {
    this.term.write('\r\n')
  }

  /** The rows the screen shows, as text. */
  screen(): string[] {
    const buffer = this.term.buffer.active
    const lines: string[] = []
    for (let y = buffer.baseY; y < buffer.baseY + this.term.rows; y++) {
      lines.push(buffer.getLine(y)?.translateToString(true) ?? '')
    }
    return lines
  }

  focus(): void {
    this.term.focus()
  }

  /**
   * Opens the terminal against the main window, wherever `el` is. xterm draws and parses with the window
   * it was opened in, and draws a frame only when none is waiting: a frame asked of a pop-out window that
   * then closes never comes, and the terminal would never draw again. The main window lasts as long as
   * Blueprint, and the terminal's element can live in any window.
   */
  private openInMainWindow(el: HTMLElement): void {
    if (el.ownerDocument === document) {
      this.term.open(el)
      return
    }
    const staging = document.createElement('div')
    document.body.append(staging)
    this.term.open(staging)
    if (this.term.element) el.append(this.term.element)
    staging.remove()
  }

  /**
   * Keeps a WebGL renderer only while the tab shows. Chromium allows about 16 WebGL contexts per renderer
   * process, which pop-out windows share; past that, the oldest lose theirs. A hidden terminal draws with
   * xterm's DOM renderer, which costs little while it is out of sight.
   */
  setVisible(visible: boolean): void {
    this.visible = visible
    if (!this.opened || this.disposed) return
    if (visible) this.loadWebgl()
    else this.dropWebgl()
  }

  /** Ligatures first, so they reach WebGL's glyph cache. Without WebGL, xterm keeps its DOM renderer. */
  private loadRenderers(): void {
    this.term.loadAddon(new LigaturesAddon())
    if (this.visible) this.loadWebgl()
  }

  private loadWebgl(): void {
    if (this.webgl || this.noWebgl) return
    try {
      const webgl = new WebglAddon()
      // A lost context goes back to the DOM renderer; the next time the tab shows tries WebGL again.
      webgl.onContextLoss(() => {
        webgl.dispose()
        if (this.webgl === webgl) this.webgl = undefined
      })
      this.term.loadAddon(webgl)
      this.webgl = webgl
    } catch {
      // No WebGL2 here: the DOM renderer draws the terminal instead.
      this.noWebgl = true
    }
  }

  /** Has the lifecycle look at the screen once its output settles, at most every 100 ms. */
  private scheduleScreenCheck(): void {
    if (this.screenTimer !== undefined) return
    this.screenTimer = setTimeout(() => {
      this.screenTimer = undefined
      if (!this.disposed) this.life.checkScreen()
    }, 100)
  }

  private dropWebgl(): void {
    this.webgl?.dispose()
    this.webgl = undefined
  }

  private scheduleFit(): void {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => this.fitToHost())
  }

  /**
   * Fits the terminal to its pane. A pane with no size (hidden behind a zoomed pane) is skipped:
   * fitting it would squeeze the program to 2 columns and make it redraw everything.
   */
  private fitToHost(): void {
    if (!this.host || this.host.clientWidth === 0 || this.host.clientHeight === 0) return
    this.fitAddon.fit()
  }
}

const sessions = new Map<string, TerminalSession>()

/** The view of the tab whose lifecycle this is, made the first time. */
export function getSession(life: TabLifecycle): TerminalSession {
  let session = sessions.get(life.tabId)
  if (!session) {
    session = new TerminalSession(life)
    sessions.set(life.tabId, session)
  }
  return session
}

export function findSession(tabId: string): TerminalSession | undefined {
  return sessions.get(tabId)
}
