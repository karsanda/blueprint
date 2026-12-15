import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { terminalKeyAction } from './keys'
import { findCount } from './find'
import type { TerminalSession } from './session'

/** Over the terminal's top right, so the newest output at the bottom stays in view. */
export function FindBar({ session }: { session: TerminalSession }) {
  const find = useSyncExternalStore(session.subscribeFind, session.getFind)
  const input = useRef<HTMLInputElement>(null)

  // Each press of the find key takes the keyboard, with the text selected to type over; an open bar has been
  // asked at least once.
  useEffect(() => {
    if (!find.open || find.asked === 0) return
    input.current?.focus()
    input.current?.select()
  }, [find.open, find.asked])

  if (!find.open) return null

  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      session.find(find.query, !e.shiftKey)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      session.closeFind()
    } else if (terminalKeyAction(e.nativeEvent, window.blueprint.platform === 'darwin') === 'find') {
      e.preventDefault()
      session.openFind()
    }
  }

  return (
    <div
      role="search"
      aria-label="Find in the terminal"
      className="absolute top-1 right-3 z-10 flex items-center gap-1 rounded-md border border-bp-line-soft bg-bp-bg py-0.5 pr-0.5 pl-2 text-[length:var(--bp-size-pane)] text-bp-ink shadow-md"
    >
      <input
        ref={input}
        aria-label="Find"
        placeholder="Find"
        spellCheck={false}
        className="w-44 bg-transparent font-mono text-[length:var(--bp-size-code)] outline-none placeholder:text-bp-muted"
        value={find.query}
        onChange={(e) => session.find(e.target.value)}
        onKeyDown={onKey}
      />
      <span aria-live="polite" className="min-w-16 text-right whitespace-nowrap text-bp-muted">
        {findCount(find)}
      </span>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Older match (Enter)"
        title="Older match (Enter)"
        disabled={find.count === 0}
        onClick={() => session.find(find.query, true)}
      >
        <ChevronUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Newer match (Shift+Enter)"
        title="Newer match (Shift+Enter)"
        disabled={find.count === 0}
        onClick={() => session.find(find.query, false)}
      >
        <ChevronDown />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Close (Escape)"
        title="Close (Escape)"
        onClick={() => session.closeFind()}
      >
        <X />
      </Button>
    </div>
  )
}
