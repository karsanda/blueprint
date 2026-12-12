import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { about, firstLine, sourceVersion, systemName } from './about'

function bin(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'bp-about-'))
  const path = join(dir, 'claude')
  writeFileSync(path, `#!/bin/sh\n${script}\n`)
  chmodSync(path, 0o755)
  return dir
}

describe('about', () => {
  it('names the system as people know it', () => {
    expect(systemName('darwin', '24.1.0', 'arm64')).toBe('macOS 24.1.0 (arm64)')
    expect(systemName('linux', '7.0.0', 'x64')).toBe('Linux 7.0.0 (x64)')
  })

  it('takes the first line of the version', () => {
    expect(firstLine('2.1.0 (Claude Code)\nmore\n')).toBe('2.1.0 (Claude Code)')
    expect(firstLine('\n')).toBeNull()
  })

  it("reports Claude Code's version and place", async () => {
    const dir = bin('echo "2.1.0 (Claude Code)"')
    const a = await about('1.0.0', { PATH: dir })
    expect(a.version).toBe('1.0.0')
    expect(a.claude).toEqual({ path: join(dir, 'claude'), version: '2.1.0 (Claude Code)' })
  })

  it("reads Blueprint's version from the package two folders up", () => {
    const root = mkdtempSync(join(tmpdir(), 'bp-pkg-'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'blueprint', version: '1.2.3' }))
    expect(sourceVersion(join(root, 'out', 'main'))).toBe('1.2.3')
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'other', version: '9' }))
    expect(sourceVersion(join(root, 'out', 'main'))).toBeNull()
    expect(sourceVersion(join(tmpdir(), 'nowhere', 'a', 'b'))).toBeNull()
  })

  it('reports a missing Claude Code', async () => {
    expect((await about('1.0.0', { PATH: mkdtempSync(join(tmpdir(), 'bp-none-')) })).claude).toBeNull()
  })

  it('gives up on a Claude Code that does not answer', async () => {
    const dir = bin('sleep 5')
    expect((await about('1.0.0', { PATH: dir }, 200)).claude).toEqual({
      path: join(dir, 'claude'),
      version: null,
    })
  })
})
