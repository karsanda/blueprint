import type { Preferences, TextSize } from './api'

export const TEXT_SIZES: readonly TextSize[] = ['smaller', 'default', 'larger', 'largest']

/** Every page's zoom: the terminals, the panes and the window's own page grow together. */
export const ZOOM: Record<TextSize, number> = { smaller: 0.9, default: 1, larger: 1.15, largest: 1.3 }

export const DEFAULT_PREFERENCES: Preferences = {
  textSize: 'default',
  notifications: true,
  claudeOptions: '',
}

export function isTextSize(value: unknown): value is TextSize {
  return typeof value === 'string' && (TEXT_SIZES as readonly string[]).includes(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A change from a page: known keys only, each of its own type. */
export function isPreferencesPatch(value: unknown): value is Partial<Preferences> {
  if (!isRecord(value)) return false
  return Object.entries(value).every(([key, v]) => {
    if (key === 'textSize') return isTextSize(v)
    if (key === 'notifications') return typeof v === 'boolean'
    if (key === 'claudeOptions') return typeof v === 'string' && v.length <= 2000
    return false
  })
}

/** Options Blueprint passes itself: a second one would fight it. */
const OWN_OPTIONS = [
  '--session-id',
  '--resume',
  '-r',
  '--continue',
  '-c',
  '--settings',
  '--print',
  '-p',
  '--fork-session',
]

export type ParsedOptions = { ok: true; args: string[] } | { ok: false; problem: string }

/** Splits as a shell would, with quotes and backslashes, but expands nothing. */
export function parseClaudeOptions(text: string): ParsedOptions {
  const args: string[] = []
  let current: string | null = null
  let quote: '"' | "'" | null = null
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? ''
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && (text[i + 1] === '"' || text[i + 1] === '\\'))
        current += text[++i] ?? ''
      else current += c
    } else if (c === '"' || c === "'") {
      quote = c
      current ??= ''
    } else if (c === '\\' && i + 1 < text.length) {
      current = (current ?? '') + (text[++i] ?? '')
    } else if (/\s/.test(c)) {
      if (current !== null) args.push(current)
      current = null
    } else {
      current = (current ?? '') + c
    }
  }
  if (quote) return { ok: false, problem: `A ${quote === '"' ? 'double' : 'single'} quote is not closed.` }
  if (current !== null) args.push(current)
  const own = args.find((a) => OWN_OPTIONS.includes(a.split('=')[0] ?? a))
  if (own)
    return {
      ok: false,
      problem: `Blueprint sets ${own.split('=')[0]} itself, so it cannot be a Claude option.`,
    }
  return { ok: true, args }
}
