import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { LigaturesAddon } from '@xterm/addon-ligatures'
import { SearchAddon } from '@xterm/addon-search'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import type { TerminalKind } from '../../../shared/api'
import { useAppearance } from '../theme/appearance'
import { FIND_MARKS, XTERM_THEMES } from '../theme/xterm'
import { TERMINAL_FONT_SIZE, TERMINAL_LINE_HEIGHT } from '../theme/sizes'
import { terminalKeyAction } from './keys'
import type { FindState } from './find'
import type { TabLifecycle, TabView } from './lifecycle'
import { WheelRows, wheelRows } from './wheel'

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

/** Lives outside React, so remounting a panel (or StrictMode) keeps the same terminal. */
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
  private noWebgl = false
  private visible = true
  private screenTimer: ReturnType<typeof setTimeout> | undefined
  private readonly wheelRows = new WheelRows()
  private readonly search = new SearchAddon()
  private findState: FindState = { open: false, asked: 0, query: '', index: -1, count: 0 }
  private readonly findListeners = new Set<() => void>()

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
      // On macOS Option acts as Alt, so the shell's Alt bindings (fzf's Alt+C) work.
      macOptionIsMeta: window.blueprint.platform === 'darwin',
    })
    this.term.loadAddon(this.fitAddon)
    this.term.loadAddon(this.search)
    this.search.onDidChangeResults(({ resultIndex, resultCount }) =>
      this.setFind({ index: resultIndex, count: resultCount }),
    )
    this.term.attachCustomKeyEventHandler((e) => {
      const action = terminalKeyAction(e, window.blueprint.platform === 'darwin')
      if (action === 'find') {
        e.preventDefault()
        this.openFind()
      }
      if (action === 'copy') {
        const selection = this.term.getSelection()
        if (selection) window.blueprint.writeClipboard(selection)
      }
      // On Linux, Chromium's own paste on these keys reaches xterm, which adds bracketed-paste marks: handling
      // it here would paste twice. Chromium does not paste on them on macOS, so Blueprint does there.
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
      useAppearance.subscribe((a, before) => {
        if (a.theme === before.theme) return
        this.term.options.theme = XTERM_THEMES[a.theme]
        // Marks keep the colours they were made with. A fresh search from the found match finds it again.
        if (this.findState.open && this.findState.query) {
          this.search.clearDecorations()
          this.find(this.findState.query)
        }
      }),
    )
  }

  attach(el: HTMLElement): void {
    this.host = el
    if (!this.opened) {
      this.openInMainWindow(el)
      this.loadRenderers()
      // Capture: xterm's own scrolling listens further in, and skips a wheel step whose default is prevented.
      this.term.element?.addEventListener('wheel', (e) => this.wheel(e), { capture: true, passive: false })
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

  readonly subscribeFind = (onChange: () => void): (() => void) => {
    this.findListeners.add(onChange)
    return () => this.findListeners.delete(onChange)
  }

  readonly getFind = (): FindState => this.findState

  /** Opened again, it marks the matches of the text it kept. */
  openFind(): void {
    const reopened = !this.findState.open
    this.setFind({ open: true, asked: this.findState.asked + 1 })
    if (reopened && this.findState.query) this.find(this.findState.query)
  }

  /**
   * Older goes up from the found match, or from the end when none is found: the Developer reads at the end, so
   * the newest match comes first. As the text grows, the found match stays found while it still matches.
   */
  find(query: string, older = true): void {
    this.setFind({ query })
    if (!query) {
      this.search.clearDecorations()
      this.term.clearSelection()
      this.setFind({ index: -1, count: 0 })
      return
    }
    const options = { decorations: FIND_MARKS[useAppearance.getState().theme] }
    if (older) this.search.findPrevious(query, options)
    else this.search.findNext(query, options)
  }

  /** The found match stays selected, to copy, and the terminal stays where it was found. */
  closeFind(): void {
    this.search.clearDecorations()
    this.setFind({ open: false, index: -1, count: 0 })
    this.term.focus()
  }

  private setFind(change: Partial<FindState>): void {
    this.findState = { ...this.findState, ...change }
    for (const onChange of this.findListeners) onChange()
  }

  /**
   * xterm draws with the window it was opened in, and asks a frame only when none is waiting: a frame asked of
   * a pop-out that then closes never comes, and the terminal never draws again. So open in the main window.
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
   * WebGL only while shown: Chromium allows about 16 WebGL contexts per renderer process, pop-outs included;
   * past that, the oldest lose theirs.
   */
  setVisible(visible: boolean): void {
    this.visible = visible
    if (!this.opened || this.disposed) return
    if (visible) this.loadWebgl()
    else this.dropWebgl()
  }

  /** Ligatures first, so they reach WebGL's glyph cache. */
  private loadRenderers(): void {
    this.term.loadAddon(new LigaturesAddon())
    if (this.visible) this.loadWebgl()
  }

  private loadWebgl(): void {
    if (this.webgl || this.noWebgl) return
    try {
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => {
        webgl.dispose()
        if (this.webgl === webgl) this.webgl = undefined
      })
      this.term.loadAddon(webgl)
      this.webgl = webgl
    } catch {
      // No WebGL2: xterm keeps its DOM renderer.
      this.noWebgl = true
    }
  }

  /**
   * Moves the scrollback as far as a page in the window would move (#118). A program that takes the mouse,
   * a full-screen program, and Shift, Ctrl or Alt keep xterm's own handling.
   */
  private wheel(e: WheelEvent): void {
    const screen = this.term.element?.querySelector('.xterm-screen')
    if (
      !screen ||
      e.deltaY === 0 ||
      e.shiftKey ||
      e.ctrlKey ||
      e.altKey ||
      this.term.modes.mouseTrackingMode !== 'none' ||
      this.term.buffer.active.type !== 'normal'
    ) {
      return
    }
    e.preventDefault()
    const rows = this.wheelRows.take(
      wheelRows(e.deltaY, e.deltaMode, screen.clientHeight / this.term.rows, this.term.rows),
    )
    if (rows !== 0) this.term.scrollLines(rows)
  }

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

  /** A pane with no size (behind a zoomed pane) is skipped: fitting would squeeze the program to 2 columns. */
  private fitToHost(): void {
    if (!this.host || this.host.clientWidth === 0 || this.host.clientHeight === 0) return
    this.fitAddon.fit()
  }
}

const sessions = new Map<string, TerminalSession>()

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
