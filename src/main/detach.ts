import { join, resolve } from 'node:path'

export function shouldDetach(o: { packaged: boolean; stdinIsTTY: boolean; isCopy: boolean }): boolean {
  return o.packaged && o.stdinIsTTY && !o.isCopy
}

/** Removed from `env` so a `blueprint <folder>` typed in one of Blueprint's own shells still detaches. */
export function takeDetachMarker(env: NodeJS.ProcessEnv): boolean {
  const had = Boolean(env['BLUEPRINT_DETACHED'])
  delete env['BLUEPRINT_DETACHED']
  return had
}

/** The Folder is made absolute, since the copy may start elsewhere. */
export function detachedArgs(argv: string[], cwd: string): string[] {
  const args = argv.slice(1)
  const at = args.findIndex((a) => !a.startsWith('-'))
  return at < 0 ? args : args.map((a, i) => (i === at ? resolve(cwd, a) : a))
}

/**
 * macOS ignores letter case in paths, so `blueprint` and `Blueprint` would share settings. e2e runs are named
 * Electron.
 */
export function devUserData(o: { packaged: boolean; name: string; appData: string }): string | null {
  return !o.packaged && o.name.toLowerCase() === 'blueprint' ? join(o.appData, 'blueprint-dev') : null
}
