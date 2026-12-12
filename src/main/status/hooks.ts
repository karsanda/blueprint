import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { StatusSignal } from '../../shared/api'

export interface HookInput {
  hook_event_name: string
  session_id: string
  transcript_path?: string
  notification_type?: string
  /** On `SessionEnd`: `clear` for `/clear`. */
  reason?: string
  prompt?: string
  tool_name?: string
  tool_use_id?: string
  file_path?: string
  last_assistant_message?: string
}

export const HOOK_EVENTS = [
  'UserPromptSubmit',
  'PreToolUse',
  'PermissionRequest',
  'PostToolUse',
  'PostToolUseFailure',
  'Notification',
  'Stop',
  'SessionEnd',
] as const
export type HookEvent = (typeof HOOK_EVENTS)[number]

/** Tools whose changes only show by comparing snapshots: shell commands and MCP tools. */
export const COMMAND_TOOLS = 'Bash|mcp__.*'

export function isCommandTool(toolName: string | undefined): boolean {
  return toolName === 'Bash' || (toolName?.startsWith('mcp__') ?? false)
}

export interface HookMatcher {
  matcher?: string
  hooks: { type: 'http'; url: string; headers: { Authorization: string }; timeout: number }[]
}

export function hookSettings(url: string, token: string): { hooks: Record<HookEvent, HookMatcher[]> } {
  const hook = (timeout: number) => ({
    type: 'http' as const,
    url,
    headers: { Authorization: `Bearer ${token}` },
    timeout,
  })
  const matcher = (event: HookEvent): HookMatcher => {
    switch (event) {
      case 'UserPromptSubmit':
        return { hooks: [hook(10)] }
      case 'PreToolUse':
        return { matcher: COMMAND_TOOLS, hooks: [hook(10)] }
      case 'PostToolUseFailure':
        return { matcher: COMMAND_TOOLS, hooks: [hook(2)] }
      case 'PermissionRequest':
      case 'PostToolUse':
        return { matcher: '*', hooks: [hook(2)] }
      default:
        return { hooks: [hook(2)] }
    }
  }
  return {
    hooks: {
      UserPromptSubmit: [matcher('UserPromptSubmit')],
      PreToolUse: [matcher('PreToolUse')],
      PermissionRequest: [matcher('PermissionRequest')],
      PostToolUse: [matcher('PostToolUse')],
      PostToolUseFailure: [matcher('PostToolUseFailure')],
      Notification: [matcher('Notification')],
      Stop: [matcher('Stop')],
      SessionEnd: [matcher('SessionEnd')],
    },
  }
}

/** Private (0700, as mkdtemp makes it): the settings files carry the hook token. */
export function createHookDir(): { dir: string; remove(): void } {
  const runtime = process.env['XDG_RUNTIME_DIR']
  const base = runtime && existsSync(runtime) ? runtime : tmpdir()
  const dir = mkdtempSync(join(base, 'blueprint-hooks-'))
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) }
}

export function writeHookSettings(dir: string, startKey: string, settings: object): string {
  const file = join(dir, `${startKey}.json`)
  writeFileSync(file, JSON.stringify(settings), { mode: 0o600 })
  return file
}

/** Claude Code then waits for the Developer's answer, but no hook says so. */
export function endsOnQuestion(message: string | undefined): boolean {
  if (!message) return false
  const last = message.trimEnd().split('\n').at(-1) ?? ''
  return /[?？][*_`)\]"'”’»]*$/.test(last.trimEnd())
}

// The notification types that mean the session in the tab waits for the Developer. agent_needs_input means a
// background session waits, so it stays out (#53).
const ASKS = new Set([
  'permission_prompt',
  'elicitation_dialog',
  'elicitation_url_dialog',
  'quota_auto_resume_stale',
])

export function signalFromHook(e: HookInput): StatusSignal | null {
  switch (e.hook_event_name) {
    case 'UserPromptSubmit':
      return { kind: 'prompt' }
    case 'PermissionRequest':
      return { kind: 'asks' }
    case 'Notification':
      return ASKS.has(e.notification_type ?? '') ? { kind: 'asks' } : null
    case 'PostToolUse':
      return { kind: 'tool-done' }
    case 'Stop':
      return endsOnQuestion(e.last_assistant_message) ? { kind: 'asks' } : { kind: 'stop' }
    default:
      return null
  }
}
