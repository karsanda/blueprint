import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { arch, release } from 'node:os'
import { join } from 'node:path'
import type { About } from '../shared/api'
import { findExecutable } from './terminal/find'
import { terminalEnv } from './terminal/spec'

/**
 * Unpackaged (`pnpm dev`, the e2e tests), Electron reports its own version. The built main script sits in
 * out/main, two folders below the package.json that holds Blueprint's.
 */
export function sourceVersion(mainDir: string): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(mainDir, '..', '..', 'package.json'), 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return null
    const { name, version } = parsed as { name?: unknown; version?: unknown }
    return name === 'blueprint' && typeof version === 'string' ? version : null
  } catch {
    return null
  }
}

const SYSTEMS: Record<string, string> = { linux: 'Linux', darwin: 'macOS', win32: 'Windows' }

export function systemName(platform: string, osRelease: string, cpu: string): string {
  return `${SYSTEMS[platform] ?? platform} ${osRelease} (${cpu})`
}

/** Claude Code prints e.g. `2.1.0 (Claude Code)`: its first line is the answer. */
export function firstLine(output: string): string | null {
  const line = output.split('\n')[0]?.trim()
  return line ? line : null
}

export async function about(
  version: string,
  env: NodeJS.ProcessEnv,
  timeoutMs = 5000,
): Promise<Omit<About, 'log'>> {
  const system = systemName(process.platform, release(), arch())
  const path = findExecutable('claude', env)
  if (!path) return { version, system, claude: null }
  const claudeVersion = await new Promise<string | null>((resolve) => {
    execFile(path, ['--version'], { env: terminalEnv(env), timeout: timeoutMs }, (err, stdout) =>
      resolve(err ? null : firstLine(stdout)),
    )
  })
  return { version, system, claude: { path, version: claudeVersion } }
}
