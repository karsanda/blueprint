import { writeSync } from 'node:fs'

export function e2eLog(line: string): void {
  if (process.env['BLUEPRINT_E2E'] !== '1') return
  const text = `[blueprint] ${line}`
  try {
    // Written at once: on macOS, output to a pipe is otherwise queued, and lines queued at the exit can be lost.
    writeSync(1, `${text}\n`)
  } catch {
    // A pipe that is full right now.
    console.log(text)
  }
}
