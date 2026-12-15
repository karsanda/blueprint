import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { format } from 'node:util'

/**
 * One log per launch, for a bug report (#121). It holds versions, Folders, terminals' starts and exits, and
 * warnings and errors from main and every page. Never what a terminal shows, a prompt or a file's content.
 */
export type Level = 'info' | 'warn' | 'error'

/** Launches whose logs stay, this one included. */
export const KEEP = 5
const NAME = /^blueprint-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-\d+\.log$/

/** `blueprint-2026-12-15T08-45-56-123Z-4242.log`: names sort by when the launch began. */
export function logName(now: Date, pid: number): string {
  return `blueprint-${now.toISOString().replaceAll(':', '-').replace('.', '-')}-${pid}.log`
}

/** The logs to remove so that `keep`, with the next one, remain: the oldest first. */
export function staleLogs(names: string[], keep: number): string[] {
  const logs = names.filter((n) => NAME.test(n)).toSorted()
  return logs.slice(0, Math.max(0, logs.length - (keep - 1)))
}

/** A line per entry: a message over several lines, such as a stack, goes on indented. */
export function logLine(now: Date, level: Level, text: string): string {
  const [first = '', ...rest] = text.trimEnd().split('\n')
  return [`${now.toISOString()} ${level.toUpperCase().padEnd(5)} ${first}`, ...rest.map((l) => `    ${l}`)]
    .join('\n')
    .concat('\n')
}

let file: string | undefined
/** The console as it was before captureConsole, so a failing log never writes to itself. */
const original = { warn: console.warn, error: console.error }

/** Starts this launch's log in `dir`, and removes all but the last few. Returns its path, or undefined. */
export function openLog(dir: string, now = new Date(), pid = process.pid, keep = KEEP): string | undefined {
  try {
    mkdirSync(dir, { recursive: true })
    for (const name of staleLogs(readdirSync(dir), keep)) rmSync(join(dir, name), { force: true })
    file = join(dir, logName(now, pid))
    appendFileSync(file, '')
    return file
  } catch (error) {
    file = undefined
    original.warn('Blueprint could not start its log:', error)
    return undefined
  }
}

export function logPath(): string | undefined {
  return file
}

/** Appends to the log only: what goes to the console already reaches it through captureConsole. */
export function log(level: Level, ...args: unknown[]): void {
  if (!file) return
  try {
    appendFileSync(file, logLine(new Date(), level, format(...args)))
  } catch {
    // A full disk or a removed folder: the console still has it.
  }
}

/** Every warning and error main prints goes to the log too. */
export function captureConsole(): void {
  console.warn = (...args: unknown[]) => {
    original.warn(...args)
    log('warn', ...args)
  }
  console.error = (...args: unknown[]) => {
    original.error(...args)
    log('error', ...args)
  }
}
