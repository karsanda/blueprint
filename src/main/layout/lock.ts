import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { folderKey } from './store'

function errorCode(err: unknown): unknown {
  return err instanceof Error && 'code' in err ? err.code : undefined
}

export function lockFile(userData: string, folder: string): string {
  return join(userData, 'locks', `${folderKey(folder)}.lock`)
}

function holder(file: string): number | null {
  try {
    const pid = Number(readFileSync(file, 'utf8').trim())
    return Number.isInteger(pid) && pid > 0 ? pid : null
  } catch {
    return null
  }
}

/** `wx` makes the file only if it does not exist, so two Blueprints cannot both take the Folder. */
export function claimFolder(file: string, pid: number, alive: (pid: number) => boolean): boolean {
  mkdirSync(dirname(file), { recursive: true })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, `${pid}\n`, { flag: 'wx' })
      return true
    } catch (err) {
      if (errorCode(err) !== 'EEXIST') throw err
    }
    const other = holder(file)
    if (other === pid) return true
    if (other !== null && alive(other)) return false
    rmSync(file, { force: true })
  }
  return false
}

export function holdFolder(userData: string, folder: string): boolean {
  try {
    return claimFolder(lockFile(userData, folder), process.pid, processAlive)
  } catch (err) {
    console.warn('Blueprint could not lock the Folder:', err)
    return true
  }
}

export function releaseFolder(file: string, pid: number): void {
  if (holder(file) === pid) rmSync(file, { force: true })
}

/** EPERM means the process runs as another user. */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return errorCode(err) === 'EPERM'
  }
}
