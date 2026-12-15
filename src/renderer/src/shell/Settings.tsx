import { useId } from 'react'
import type { Theme, ThemeChoice } from '../../../shared/api'
import { Button } from '@/components/ui/button'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useAppearance } from '../theme/appearance'
import { keyGroups, rowLabel } from './key_sheet'
import { THEME_LABEL } from './labels'
import {
  AboutSection,
  ClaudeOptionsSection,
  NotificationsSection,
  TextSizeSection,
  usePreferences,
} from './PreferenceSections'

const CHOICES: { choice: ThemeChoice; label: string; note: string }[] = [
  { choice: 'blueprint', label: THEME_LABEL.blueprint, note: 'The drafting blue.' },
  { choice: 'light', label: THEME_LABEL.light, note: 'Slate ink on matte grey paper.' },
  { choice: 'dark', label: THEME_LABEL.dark, note: 'Pale ink on a slate sheet.' },
  { choice: 'system', label: THEME_LABEL.system, note: 'Light or Dark, as the desktop is.' },
]

/** [paper, sheet, agent] */
const SWATCH: Record<Theme, [string, string, string]> = {
  blueprint: ['#1d3a5f', '#162d4b', '#ffc23d'],
  light: ['#e1e4e6', '#eceeed', '#b86e00'],
  dark: ['#131b25', '#0d131b', '#ffc23d'],
}

export function Settings({ onClose }: { onClose: () => void }) {
  const { choice } = useAppearance()
  const preferences = usePreferences()
  const labelId = useId()
  return (
    // Scrolls inside the Folder area, so a short window keeps the header and the sidebar in place. Sized by that
    // area, not the window, since the sidebar takes part of it (#119): narrow, Settings shrink to fit; wide, Keys
    // go beside the rest.
    <div className="@container flex h-full overflow-auto p-4">
      <section
        aria-label="Settings"
        className="m-auto flex w-full max-w-[460px] min-w-0 flex-col gap-4 border border-bp-line-soft bg-bp-sheet p-5 outline outline-offset-[3px] outline-bp-line-faint @4xl:max-w-[960px]"
      >
        <h1 className="text-[11px] font-semibold tracking-[0.13em] text-bp-head uppercase">Settings</h1>
        <div className="grid gap-4 @4xl:grid-cols-2 @4xl:gap-8">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-2">
              <h2 id={labelId} className="text-bp-head">
                Colour theme
              </h2>
              <RadioGroup
                aria-labelledby={labelId}
                value={choice}
                onValueChange={(value) => {
                  const picked = CHOICES.find((c) => c.choice === value)
                  if (picked) window.blueprint.setThemeChoice(picked.choice)
                }}
              >
                {CHOICES.map((c) => (
                  // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- the radio inside is the control
                  <label
                    key={c.choice}
                    className="flex cursor-pointer items-center gap-3 border border-transparent px-2 py-1.5 hover:bg-bp-sel has-[[data-checked]]:border-bp-line-faint has-[[data-checked]]:bg-bp-sel"
                  >
                    <RadioGroupItem value={c.choice} aria-label={c.label} />
                    <Swatch choice={c.choice} />
                    <span className="flex flex-col">
                      <span className="text-bp-ink">{c.label}</span>
                      <span className="text-[12px] text-bp-muted">{c.note}</span>
                    </span>
                  </label>
                ))}
              </RadioGroup>
            </div>
            {preferences && (
              <>
                <TextSizeSection size={preferences.textSize} />
                <NotificationsSection on={preferences.notifications} />
                <ClaudeOptionsSection saved={preferences.claudeOptions} />
              </>
            )}
            <AboutSection />
          </div>
          <div className="min-w-0">
            <Keys />
          </div>
        </div>
        <Button className="self-end" onClick={onClose}>
          Done
        </Button>
      </section>
    </div>
  )
}

function Keys() {
  const groups = keyGroups(window.blueprint.platform)
  return (
    <div className="@container flex flex-col gap-2">
      <h2 className="text-bp-head">Keys</h2>
      {/* Narrower than this, a chord such as Ctrl+Shift+Alt+H / J / K / L wraps at its spaces, so what it does keeps room. */}
      <table aria-label="Keys" className="w-full border-collapse text-left">
        {groups.map((g) => (
          <tbody key={g.title}>
            <tr>
              <th
                colSpan={2}
                scope="colgroup"
                className="pt-2 pb-1 text-[10px] font-semibold tracking-[0.13em] text-bp-muted uppercase"
              >
                {g.title}
              </th>
            </tr>
            {g.rows.map((r) => (
              <tr key={rowLabel(r)} className="border-t border-bp-line-faint">
                <td className="py-1 pr-3 align-top font-mono text-[12px] text-bp-ink @sm:whitespace-nowrap">
                  {rowLabel(r)}
                </td>
                <td className="py-1 text-bp-muted">{r.does}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}

function Swatch({ choice }: { choice: ThemeChoice }) {
  const themes: Theme[] = choice === 'system' ? ['light', 'dark'] : [choice]
  return (
    <span aria-hidden="true" className="flex shrink-0 gap-0.5">
      {themes.map((t) => (
        <span
          key={t}
          className="flex size-6 items-end justify-end border border-bp-line-faint p-0.5"
          style={{ background: `linear-gradient(135deg, ${SWATCH[t][0]} 50%, ${SWATCH[t][1]} 50%)` }}
        >
          <span className="size-1.5" style={{ background: SWATCH[t][2] }} />
        </span>
      ))}
    </span>
  )
}
