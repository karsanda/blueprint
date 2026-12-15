import { useEffect, useId, useState } from 'react'
import type { About, Preferences, TextSize } from '../../../shared/api'
import { TEXT_SIZES } from '../../../shared/preferences'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'

const SIZE_LABEL: Record<TextSize, string> = {
  smaller: 'Smaller',
  default: 'Default',
  larger: 'Larger',
  largest: 'Largest',
}

const heading = 'text-bp-head'
const note = 'text-[12px] text-bp-muted'

export function usePreferences(): Preferences | null {
  const [preferences, setPreferences] = useState<Preferences | null>(null)
  useEffect(() => {
    const off = window.blueprint.onPreferences(setPreferences)
    void window.blueprint.getPreferences().then(setPreferences)
    return off
  }, [])
  return preferences
}

export function TextSizeSection({ size }: { size: TextSize }) {
  const labelId = useId()
  return (
    <div className="flex flex-col gap-2">
      <h2 id={labelId} className={heading}>
        Text size
      </h2>
      <RadioGroup
        aria-labelledby={labelId}
        value={size}
        onValueChange={(value) => {
          const picked = TEXT_SIZES.find((s) => s === value)
          if (picked) void window.blueprint.setPreferences({ textSize: picked })
        }}
        className="flex flex-row flex-wrap gap-1"
      >
        {TEXT_SIZES.map((s) => (
          // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- the radio inside is the control
          <label
            key={s}
            className="flex cursor-pointer items-center gap-2 border border-transparent px-2 py-1.5 hover:bg-bp-sel has-[[data-checked]]:border-bp-line-faint has-[[data-checked]]:bg-bp-sel"
          >
            <RadioGroupItem value={s} aria-label={SIZE_LABEL[s]} />
            <span className="text-bp-ink">{SIZE_LABEL[s]}</span>
          </label>
        ))}
      </RadioGroup>
    </div>
  )
}

export function NotificationsSection({ on }: { on: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className={heading}>Notifications</h2>
      <label className="flex cursor-pointer items-start gap-3 px-2 py-1.5 hover:bg-bp-sel">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => void window.blueprint.setPreferences({ notifications: e.currentTarget.checked })}
          className="mt-0.5 size-4 shrink-0 accent-bp-agent"
        />
        <span className="flex flex-col">
          <span className="text-bp-ink">Show a desktop notification when a session needs me</span>
          <span className={note}>
            Only while Blueprint is not in front. The marks on tabs show either way.
          </span>
        </span>
      </label>
    </div>
  )
}

type OptionsMessage = { kind: 'saved' } | { kind: 'problem'; text: string } | null

export function ClaudeOptionsSection({ saved }: { saved: string }) {
  const [text, setText] = useState(saved)
  const [message, setMessage] = useState<OptionsMessage>(null)
  const fieldId = useId()
  const messageId = useId()
  // A change from elsewhere, such as another save, replaces what the field shows.
  const [shown, setShown] = useState(saved)
  if (shown !== saved) {
    setShown(saved)
    setText(saved)
  }

  const save = async (): Promise<void> => {
    const problem = await window.blueprint.setPreferences({ claudeOptions: text })
    setMessage(problem === null ? { kind: 'saved' } : { kind: 'problem', text: problem })
  }

  return (
    <div className="flex flex-col gap-2">
      <h2 className={heading}>
        <label htmlFor={fieldId}>Claude options</label>
      </h2>
      <p className={note}>
        Added to each new Claude session, as on the command line. For example:{' '}
        <code className="font-mono whitespace-nowrap text-bp-ink">--model opus</code>
      </p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Input
          id={fieldId}
          value={text}
          spellCheck={false}
          aria-invalid={message?.kind === 'problem'}
          aria-describedby={message ? messageId : undefined}
          onChange={(e) => {
            setText(e.currentTarget.value)
            setMessage(null)
          }}
          className="font-mono text-[12px]"
        />
        <Button type="submit" disabled={text === saved && message?.kind !== 'problem'}>
          Save options
        </Button>
      </form>
      <p
        id={messageId}
        role="status"
        className={message?.kind === 'problem' ? 'text-[12px] text-bp-wait' : note}
      >
        {message?.kind === 'saved' && 'New Claude sessions start with these options.'}
        {message?.kind === 'problem' && message.text}
      </p>
    </div>
  )
}

export function AboutSection() {
  const [about, setAbout] = useState<About | null>(null)
  const labelId = useId()
  useEffect(() => {
    let live = true
    void window.blueprint.getAbout().then((a) => live && setAbout(a))
    return () => {
      live = false
    }
  }, [])
  const claude = (): string => {
    if (!about) return 'Looking…'
    if (!about.claude) return 'Blueprint cannot find Claude Code on your PATH.'
    return `${about.claude.version ?? 'Version unknown'}, at ${about.claude.path}`
  }
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-2">
      <h2 id={labelId} className={heading}>
        About
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12px] select-text">
        <dt className="text-bp-muted">Blueprint</dt>
        <dd className="font-mono text-bp-ink">{about?.version ?? '…'}</dd>
        <dt className="text-bp-muted">System</dt>
        <dd className="font-mono text-bp-ink">{about?.system ?? '…'}</dd>
        <dt className="text-bp-muted">Claude Code</dt>
        <dd className="font-mono break-all text-bp-ink">{claude()}</dd>
        <dt className="text-bp-muted">Log</dt>
        <dd data-testid="log-path" className="font-mono break-all text-bp-ink">
          {about ? (about.log ?? 'Blueprint could not start a log for this launch.') : '…'}
        </dd>
      </dl>
      {about?.log && (
        <>
          <p className={note}>Attach the log to a bug report. It holds no terminal text, prompts or files.</p>
          <Button className="self-start" onClick={() => window.blueprint.showLog()}>
            Show log
          </Button>
        </>
      )}
    </div>
  )
}
