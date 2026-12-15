import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { type ActionId, filterEntries, type PaletteEntry } from './actions'

/**
 * The palette of actions (#125): a search field over the list. The arrow keys move, Enter or a click runs, and
 * Escape closes. Closing gives the keyboard back to what had it, then the action runs.
 */
export function Palette({
  open,
  entries,
  container,
  onRun,
  onClose,
  returnTo,
}: {
  open: boolean
  entries: PaletteEntry[]
  /** The body of the window the keyboard was in: a pop-out has its own. */
  container?: HTMLElement
  onRun: (id: ActionId) => void
  onClose: () => void
  /** Takes the keyboard back on close; else what had it when the palette opened. */
  returnTo?: HTMLElement | null
}) {
  const input = useRef<HTMLInputElement>(null)
  const run = (entry: PaletteEntry): void => {
    onClose()
    // After the dialog has handed the keyboard back, so an action that moves it, such as a new tab, wins.
    const win = container?.ownerDocument.defaultView ?? window
    win.requestAnimationFrame(() => onRun(entry.id))
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        container={container}
        initialFocus={input}
        finalFocus={returnTo ? { current: returnTo } : true}
        className="top-[18%] w-[34rem] -translate-y-0 gap-0 p-0"
      >
        <DialogTitle className="sr-only">Palette</DialogTitle>
        {/* Unmounted on close, so each opening starts with an empty field. */}
        <PaletteSearch entries={entries} input={input} onRun={run} />
      </DialogContent>
    </Dialog>
  )
}

function PaletteSearch({
  entries,
  input,
  onRun,
}: {
  entries: PaletteEntry[]
  input: RefObject<HTMLInputElement | null>
  onRun: (entry: PaletteEntry) => void
}) {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const listId = useId()
  const shown = filterEntries(entries, query)
  const active = shown[Math.min(at, shown.length - 1)]
  const optionId = (entry: PaletteEntry) => `${listId}-${entry.id}`
  const activeId = active ? optionId(active) : undefined

  useEffect(() => {
    if (activeId) list.current?.ownerDocument.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (shown.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setAt((Math.min(at, shown.length - 1) + step + shown.length) % shown.length)
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (active) onRun(active)
    }
  }

  return (
    <>
      <input
        ref={input}
        role="combobox"
        aria-label="Action"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={activeId}
        placeholder="Type an action"
        spellCheck={false}
        className="border-b border-bp-line-faint bg-transparent px-3 py-2.5 text-[length:var(--bp-size-pane)] text-bp-ink outline-none placeholder:text-bp-muted"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setAt(0)
        }}
        onKeyDown={onKey}
      />
      {shown.length === 0 ? (
        <p className="px-3 py-3 text-[length:var(--bp-size-pane)] text-bp-muted">No action matches.</p>
      ) : (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label="Actions"
          className="max-h-80 overflow-y-auto py-1 text-[length:var(--bp-size-pane)]"
        >
          {shown.map((entry) => (
            <li
              key={entry.id}
              id={optionId(entry)}
              role="option"
              aria-selected={entry === active}
              className="flex cursor-default items-baseline gap-3 px-3 py-1.5 text-bp-ink aria-selected:bg-bp-line-soft"
              onMouseMove={() => setAt(shown.indexOf(entry))}
              onClick={() => onRun(entry)}
            >
              <span className="min-w-0 flex-1 truncate">{entry.title}</span>
              {entry.keys && (
                <kbd className="font-mono text-[length:var(--bp-size-count)] whitespace-nowrap text-bp-muted">
                  {entry.keys}
                </kbd>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
