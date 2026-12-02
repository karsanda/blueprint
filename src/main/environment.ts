import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'

export type Runner = (file: string, args: string[]) => Promise<string>

const LIMIT_MS = 5000
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const SKIP = new Set(['PWD', 'OLDPWD', 'SHLVL', '_', 'TERM', 'COLUMNS', 'LINES'])

/** Started from the desktop, whose environment is shorter than a terminal's: a terminal always sets TERM. */
export function needsLoginEnvironment(env: NodeJS.ProcessEnv): boolean {
  return !env['TERM']
}

export function parseMarkedEnv(output: string, marker: string): Record<string, string> | null {
  const lines = output.split('\n')
  const start = lines.indexOf(marker)
  const end = lines.indexOf(marker, start + 1)
  if (start < 0 || end < 0) return null
  const env: Record<string, string> = {}
  for (const line of lines.slice(start + 1, end)) {
    const at = line.indexOf('=')
    const name = line.slice(0, at)
    if (at > 0 && NAME.test(name)) env[name] = line.slice(at + 1)
  }
  return env
}

export function mergeEnvironment(
  current: NodeJS.ProcessEnv,
  login: Record<string, string>,
): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...current }
  for (const [name, value] of Object.entries(login)) {
    if (SKIP.has(name)) continue
    if (name === 'PATH' || merged[name] === undefined) merged[name] = value
  }
  return merged
}

/**
 * Keeps the Developer's rc files from holding Blueprint back: no input, and a process group of its own,
 * killed with SIGKILL at the limit because an interactive shell ignores SIGTERM.
 */
export function shellRunner({
  limitMs = LIMIT_MS,
  cwd = homedir(),
  env = process.env,
}: { limitMs?: number; cwd?: string; env?: NodeJS.ProcessEnv } = {}): Runner {
  return (file, args) =>
    new Promise((resolve, reject) => {
      const child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
      let output = ''
      const killGroup = (): void => {
        try {
          if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL')
        } catch {
          // The group has already gone.
        }
      }
      const timer = setTimeout(() => {
        killGroup()
        reject(new Error(`The login shell took longer than ${limitMs} ms`))
      }, limitMs)
      // Output already written may still be in the pipe when the shell exits: take it once the pipe closes.
      const done = (): void => resolve(output)
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        output += chunk
      })
      child.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      child.on('exit', () => {
        clearTimeout(timer)
        // Programs the rc files left behind in the shell's group go with it.
        killGroup()
        child.stdout.once('close', done)
        setTimeout(done, 100)
      })
    })
}

const run: Runner = shellRunner()

/** `-i -l` so the profile and rc files run as in a terminal. */
export async function loginEnvironment(
  shell: string,
  runner: Runner = run,
  marker: string = `BLUEPRINT-ENV-${randomUUID()}`,
): Promise<Record<string, string> | null> {
  const script = `printf '\\n%s\\n' '${marker}'; env; printf '%s\\n' '${marker}'`
  try {
    return parseMarkedEnv(await runner(shell, ['-i', '-l', '-c', script]), marker)
  } catch {
    return null
  }
}
