import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ReviewState, SavedConversation, StartRequest, StatusSignal } from '../../shared/api'
import { ReviewService } from '../review/service'
import { TerminalManager } from './manager'
import { TabStarts } from './starts'

const dirs: string[] = []
const cleanups: (() => Promise<void> | void)[] = []
function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  for (const clean of cleanups.splice(0).toReversed()) await clean()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** Runs git for the test's own setup, away from the Developer's global and system config. */
function git(repo: string, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: repo, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } },
  )
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** A Claude start of a tab, as the renderer asks for one. */
function claude(tabId = 'claude-1', extra: Partial<StartRequest> = {}): StartRequest {
  return { tabId, kind: 'claude', cols: 80, rows: 24, ...extra }
}

const SESSION = '0f8fad5b-d9cb-469f-a165-70867728950e'

interface RigOptions {
  holdsFolder?: boolean
  /** Leaves `claude` off the PATH. */
  noClaude?: boolean
}

async function rig({ holdsFolder = true, noClaude = false }: RigOptions = {}) {
  const repo = temp('bp-starts-repo-')
  git(repo, 'init', '-q')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'first')

  // A `claude` and a shell that record their arguments, one line per start, and wait.
  const home = temp('bp-starts-home-')
  const bin = join(home, 'bin')
  mkdirSync(bin)
  const log = join(home, 'started')
  const program = `#!/bin/sh\necho "$0 $*" >> "${log}"\nexec sleep 30\n`
  if (!noClaude) writeFileSync(join(bin, 'claude'), program)
  writeFileSync(join(bin, 'shell'), program)
  for (const name of noClaude ? ['shell'] : ['claude', 'shell']) chmodSync(join(bin, name), 0o755)
  const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: home, SHELL: join(bin, 'shell') }

  const signals: [string, StatusSignal][] = []
  const conversations: [string, SavedConversation | null][] = []
  const states: ReviewState[] = []
  const forgotten: string[] = []
  const keys: string[] = []

  const manager = new TerminalManager({ data: () => undefined, exit: () => undefined })
  const review = new ReviewService(
    temp('bp-starts-run-'),
    (s) => states.push(s),
    () => undefined,
    {
      pollMs: 50,
    },
  )
  await review.setFolder(repo)
  const starts = new TabStarts({
    folder: repo,
    holdsFolder,
    manager,
    review,
    notifier: { forget: (tabId) => forgotten.push(tabId) },
    sendSignal: (tabId, signal) => signals.push([tabId, signal]),
    sendConversation: (tabId, conversation) => conversations.push([tabId, conversation]),
    hookSettingsFor: (startKey) => {
      keys.push(startKey)
      return join(home, `settings-${startKey}.json`)
    },
    hookUrlFor: (startKey) => `http://127.0.0.1:1/hook/${startKey}`,
    env,
    managedDir: join(home, 'managed'),
  })
  cleanups.push(async () => {
    starts.close()
    manager.killAll()
    review.close()
    await review.idle()
  })

  const started = (): string[] => {
    try {
      return readFileSync(log, 'utf8').trim().split('\n').filter(Boolean)
    } catch {
      return []
    }
  }
  /** The key of the `i`th Claude start. */
  const key = (i: number): string => {
    const found = keys[i]
    if (found === undefined) throw new Error(`No Claude start ${i}`)
    return found
  }
  const transcript = (): SavedConversation => {
    const file = join(home, `${SESSION}.jsonl`)
    writeFileSync(file, '')
    return { sessionId: SESSION, transcript: file }
  }
  return {
    repo,
    home,
    starts,
    review,
    signals,
    conversations,
    states,
    forgotten,
    keys,
    key,
    started,
    transcript,
  }
}

describe('TabStarts', () => {
  describe('starting Claude', () => {
    it('starts a new conversation with its own session id and hook settings', async () => {
      const r = await rig()
      const result = await r.starts.start(claude())
      expect(result.ok).toBe(true)
      await expect.poll(r.started).toHaveLength(1)
      expect(r.keys).toHaveLength(1)
      expect(r.started()[0]).toMatch(
        new RegExp(`claude --session-id [0-9a-f-]{36} --settings .*settings-${r.keys[0]}\\.json$`),
      )
      expect(r.starts.owns(r.key(0))).toBe(true)
      expect(r.conversations).toEqual([['claude-1', null]])
    })

    it('resumes a saved conversation whose transcript is still there', async () => {
      const r = await rig()
      const saved = r.transcript()
      const result = await r.starts.start(claude('claude-1', { resume: saved }))
      expect(result).toMatchObject({ ok: true, resumed: true })
      await expect.poll(r.started).toHaveLength(1)
      expect(r.started()[0]).toContain(`--resume ${SESSION}`)
      expect(r.conversations).toEqual([['claude-1', saved]])
    })

    it('starts anew when the saved transcript is gone', async () => {
      const r = await rig()
      const result = await r.starts.start(
        claude('claude-1', {
          resume: { sessionId: SESSION, transcript: join(r.home, `${SESSION}.jsonl`) },
        }),
      )
      expect(result).toMatchObject({ ok: true, resumed: false })
      await expect.poll(r.started).toHaveLength(1)
      expect(r.started()[0]).toContain('--session-id')
      expect(r.conversations).toEqual([['claude-1', null]])
    })

    it('resumes nothing when another Blueprint holds the Folder', async () => {
      const r = await rig({ holdsFolder: false })
      const result = await r.starts.start(claude('claude-1', { resume: r.transcript() }))
      expect(result).toMatchObject({ ok: true, resumed: false, heldElsewhere: true })
      await expect.poll(r.started).toHaveLength(1)
      expect(r.started()[0]).toContain('--session-id')
    })

    it("says why Claude Code's settings block the hooks", async () => {
      const r = await rig()
      mkdirSync(join(r.repo, '.claude'))
      writeFileSync(join(r.repo, '.claude', 'settings.json'), JSON.stringify({ disableAllHooks: true }))
      const result = await r.starts.start(claude())
      expect(result).toMatchObject({ ok: true, hooksBlocked: expect.stringContaining('disableAllHooks') })
    })

    it('fails when Claude Code is not installed', async () => {
      const r = await rig({ noClaude: true })
      const result = await r.starts.start(claude())
      expect(result).toMatchObject({ ok: false, failure: { reason: 'not-installed' } })
      expect(r.keys.some((key) => r.starts.owns(key))).toBe(false)
    })

    it('a tab closed while its review session starts spawns nothing', async () => {
      const r = await rig()
      const starting = r.starts.start(claude())
      r.starts.stop('claude-1')
      expect(await starting).toEqual({
        ok: false,
        failure: { reason: 'spawn-failed', message: 'The tab was closed.' },
      })
      expect(r.started()).toEqual([])
      expect(r.starts.owns(r.key(0))).toBe(false)
    })

    it('a tab started again while its review session starts keeps only the newer start', async () => {
      const r = await rig()
      const first = r.starts.start(claude())
      const second = r.starts.start(claude())
      expect(await first).toMatchObject({ ok: false, failure: { message: 'The tab was closed.' } })
      expect(await second).toMatchObject({ ok: true })
      await expect.poll(r.started).toHaveLength(1)
      expect(r.starts.owns(r.key(0))).toBe(false)
      expect(r.starts.owns(r.key(1))).toBe(true)
    })
  })

  describe('hooks', () => {
    it("sends a hook's status to the tab whose start made the key", async () => {
      const r = await rig()
      await r.starts.start(claude('claude-1'))
      await r.starts.start(claude('claude-2'))
      await r.starts.hook(r.key(1), { hook_event_name: 'Stop', session_id: 'a' })
      expect(r.signals).toEqual([['claude-2', { kind: 'stop' }]])
    })

    it("ignores a restarted tab's old start", async () => {
      const r = await rig()
      await r.starts.start(claude())
      await r.starts.start(claude())
      expect(r.starts.owns(r.key(0))).toBe(false)
      await r.starts.hook(r.key(0), { hook_event_name: 'Stop', session_id: 'a' })
      expect(r.signals).toEqual([])
    })

    it('reports the conversation a prompt is in', async () => {
      const r = await rig()
      await r.starts.start(claude())
      r.conversations.length = 0
      const saved = r.transcript()
      await r.starts.hook(r.key(0), {
        hook_event_name: 'UserPromptSubmit',
        session_id: saved.sessionId,
        transcript_path: saved.transcript,
        prompt: 'go',
      })
      expect(r.conversations).toEqual([['claude-1', saved]])
    })

    it("gives the review the tab's edits", async () => {
      const r = await rig()
      r.review.setView({ range: 'session', visible: true, tabId: 'claude-1' })
      await r.starts.start(claude())
      writeFileSync(join(r.repo, 'b.txt'), 'new\n')
      await r.starts.hook(r.key(0), {
        hook_event_name: 'PostToolUse',
        session_id: 'a',
        tool_name: 'Write',
        file_path: join(r.repo, 'b.txt'),
      })
      await expect
        .poll(() => {
          const last = r.states.at(-1)
          return last?.kind === 'changes' ? last.changes.map((c) => [c.path, c.by]) : []
        })
        .toEqual([['b.txt', ['claude-1']]])
    })
  })

  describe('stopping', () => {
    it("ends the tab's program and forgets its start and notification", async () => {
      const r = await rig()
      const result = await r.starts.start(claude())
      if (!result.ok) throw new Error('Claude did not start')
      r.starts.stop('claude-1')
      await expect.poll(() => alive(result.pid)).toBe(false)
      expect(r.starts.owns(r.key(0))).toBe(false)
      expect(r.forgotten).toEqual(['claude-1'])
      await r.starts.hook(r.key(0), { hook_event_name: 'Stop', session_id: 'a' })
      expect(r.signals).toEqual([])
    })
  })

  describe('shells', () => {
    it('starts the shell without hooks', async () => {
      const r = await rig()
      const result = await r.starts.start({ tabId: 'shell-1', kind: 'shell', cols: 80, rows: 24 })
      expect(result).toEqual({ ok: true, pid: expect.any(Number) })
      await expect.poll(r.started).toHaveLength(1)
      // On macOS shells start as login shells: `shell -l`.
      expect(r.started()[0]).toMatch(/\/shell( -l)?$/)
      expect(r.keys).toEqual([])
      expect(r.conversations).toEqual([])
    })
  })
})
