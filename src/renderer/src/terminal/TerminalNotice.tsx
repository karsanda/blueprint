import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { TerminalKind } from '../../../shared/api'
import type { TerminalStatus } from './lifecycle'

/** What ended, in the Developer's words: an exit code, or the signal that stopped it. */
function ending(status: TerminalStatus): string {
  const exit = status.exit
  if (!exit) return ''
  return exit.signal ? `signal ${exit.signal}` : `code ${exit.exitCode}`
}

const NOTICE_TEXT: Record<NonNullable<TerminalStatus['notice']>, string> = {
  'conversation-lost': 'The last conversation could not be found, so a new one started.',
  'held-elsewhere': 'This Folder is open in another Blueprint window, so a new conversation started.',
}

/** A bar under a terminal whose program ended or could not start, with a way to start it again. */
export function TerminalNotice({
  kind,
  status,
  onRestart,
  onDismiss,
}: {
  kind: TerminalKind
  status: TerminalStatus
  onRestart: () => void
  /** Hides one of a running terminal's muted lines. */
  onDismiss: (which: 'notice' | 'hooksBlocked') => void
}) {
  if (status.state === 'running') {
    const lines: { which: 'notice' | 'hooksBlocked'; text: string }[] = []
    if (status.notice) lines.push({ which: 'notice', text: NOTICE_TEXT[status.notice] })
    if (status.hooksBlocked) {
      lines.push({
        which: 'hooksBlocked',
        text: `${status.hooksBlocked} Blueprint cannot see this session's status or tell which Changes are Claude's.`,
      })
    }
    return lines.map(({ which, text }) => (
      <Alert key={which} className="mt-1.5">
        <AlertDescription>{text}</AlertDescription>
        <Button size="sm" onClick={() => onDismiss(which)}>
          Dismiss
        </Button>
      </Alert>
    ))
  }
  if (status.state !== 'exited' && status.state !== 'failed') return null
  const failure = status.failure
  const program = kind === 'claude' ? 'Claude Code' : 'Shell'
  const action = kind === 'shell' && status.state === 'exited' ? 'New shell' : 'Restart'

  return (
    <Alert variant={failure ? 'warning' : 'default'} className="mt-1.5">
      <AlertDescription>
        {failure ? (
          <>
            <p>{failure.message}</p>
            {failure.reason === 'not-installed' && (
              <p className="font-mono text-[length:var(--bp-size-count)] text-bp-muted">{failure.fix}</p>
            )}
          </>
        ) : (
          <p>
            {program} exited ({ending(status)}).
          </p>
        )}
      </AlertDescription>
      <Button size="sm" onClick={onRestart}>
        {action}
      </Button>
    </Alert>
  )
}
