import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Change, Overlap, ReviewRange, ReviewState } from '../../shared/api'
import type { HookInput } from '../status/hooks'
import { ReviewService } from './service'

const dirs: string[] = []
const services: ReviewService[] = []
function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  for (const s of services.splice(0)) {
    s.close()
    // A snapshot returns before its copy into the store ends; the folder may go only after that.
    await s.idle()
  }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function git(repo: string, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: repo, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } },
  )
}

function makeRepo(): string {
  const repo = temp('bp-repo-')
  git(repo, 'init', '-q')
  writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'first')
  return repo
}

/** Sleep after each slow `add`: longer than WAIT_MS, far under KILL_MS. */
const SLOW_MS = 800
const SLOW_DIFF_MS = 300
const WAIT_MS = 200
const KILL_MS = 5000

interface FakeGit {
  git: string
  /**
   * `hangs`: that many next adds hang. `slow`: every add sleeps SLOW_MS after it ran, so it reads the Folder
   * at once but ends late. `hangOpen`: rev-parse hangs. `lateWrite`: the next add first copies every file
   * of `from` into `to`, dated as `from/.date`, as a git of an earlier run that finishes late would write it.
   */
  set(switches: {
    hangs?: number
    slow?: boolean
    slowDiff?: boolean
    hangOpen?: boolean
    lateWrite?: { from: string; to: string }
  }): void
}

function fakeGit(): FakeGit {
  const dir = temp('bp-fake-git-')
  const program = join(dir, 'git')
  writeFileSync(
    program,
    [
      '#!/bin/sh',
      `d='${dir}'`,
      'if [ "$1" = rev-parse ] && [ -e "$d/hang-open" ]; then exec sleep 5; fi',
      'if [ "$1" = add ]; then',
      '  if [ -e "$d/late-write" ]; then',
      '    from=$(sed -n 1p "$d/late-write"); to=$(sed -n 2p "$d/late-write"); rm "$d/late-write"',
      '    for f in "$from"/*; do cp "$f" "$to/" && touch -r "$from/.date" "$to/$(basename "$f")"; done',
      '  fi',
      '  n=$(cat "$d/hangs" 2>/dev/null || echo 0)',
      '  if [ "$n" -gt 0 ]; then echo $((n - 1)) >"$d/hangs"; exec sleep 5; fi',
      `  if [ -e "$d/slow" ]; then git "$@"; s=$?; sleep ${SLOW_MS / 1000}; exit $s; fi`,
      'fi',
      `if [ "$1" = diff ] && [ -e "$d/slow-diff" ]; then sleep ${SLOW_DIFF_MS / 1000}; fi`,
      'exec git "$@"',
      '',
    ].join('\n'),
  )
  chmodSync(program, 0o755)
  const flag = (name: string, on: boolean): void => {
    if (on) writeFileSync(join(dir, name), '')
    else rmSync(join(dir, name), { force: true })
  }
  return {
    git: program,
    set({ hangs, slow, slowDiff, hangOpen, lateWrite }) {
      if (lateWrite) writeFileSync(join(dir, 'late-write'), `${lateWrite.from}\n${lateWrite.to}\n`)
      if (hangs !== undefined) writeFileSync(join(dir, 'hangs'), String(hangs))
      if (slow !== undefined) flag('slow', slow)
      if (slowDiff !== undefined) flag('slow-diff', slowDiff)
      if (hangOpen !== undefined) flag('hang-open', hangOpen)
    },
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const READING: ReviewState = { kind: 'waiting', message: 'Review is reading this Folder with Git.' }
const GIT_FAILED: ReviewState = {
  kind: 'waiting',
  message: 'Review could not read this Folder with Git. It tries again shortly.',
}
const LATE_TURN = "Git read this Folder slowly, so Claude's first changes in this turn may be missing."
const LATE_SESSION = "Git read this Folder slowly, so Claude's first changes in this session may be missing."
const NO_PROMPT: ReviewState = {
  kind: 'waiting',
  message: 'No prompt yet. Changes show here after your first prompt.',
}

const KEY = 'k'
const prompt = (extra: Partial<HookInput> = {}): HookInput => ({
  hook_event_name: 'UserPromptSubmit',
  session_id: 's1',
  prompt: 'do it',
  ...extra,
})
const post = (file: string, extra: Record<string, unknown> = {}): HookInput => ({
  hook_event_name: 'PostToolUse',
  session_id: 's1',
  tool_name: 'Write',
  file_path: file,
  ...extra,
})

const mark = (changes: Change[]): [string, string[]][] => changes.map((c) => [c.path, c.by])

interface Rig {
  repo: string
  svc: ReviewService
  states: ReviewState[]
  overlaps: Overlap[][]
  last(): ReviewState
  write(name: string, text?: string): void
  claudeWrites(name: string, text?: string): Promise<void>
  /** Refreshes as it waits, 5 s by default: on a busy CI runner Git can take most of Vitest's 1 s. */
  listed(range: ReviewRange, expected: [string, string[]][], timeout?: number): Promise<[string, string[]][]>
}

interface RigOptions {
  start?: boolean
  repo?: string
  /** The dir that keeps sessions across runs. */
  kept?: string
  resume?: string
  git?: string
  waitMs?: number
  timeoutMs?: number
  openTimeoutMs?: number
}

async function rig({ start, repo: given, kept, resume, ...opts }: RigOptions = {}): Promise<Rig> {
  const repo = given ?? makeRepo()
  const states: ReviewState[] = []
  const overlaps: Overlap[][] = []
  const svc = new ReviewService(
    temp('bp-run-'),
    (s) => states.push(s),
    (o) => overlaps.push(o),
    {
      pollMs: 50,
      ...opts,
    },
  )
  services.push(svc)
  await svc.setFolder(repo, kept)
  if (start !== false) await svc.startSession('claude-1', KEY, resume)
  const write = (name: string, text = 'x\n') => writeFileSync(join(repo, name), text)
  return {
    repo,
    svc,
    states,
    overlaps,
    last: () => states[states.length - 1],
    write,
    async claudeWrites(name, text) {
      write(name, text)
      await svc.hook(KEY, post(join(repo, name)))
    },
    async listed(range, expected, timeout) {
      svc.setView({ range, visible: false, tabId: null })
      await vi.waitFor(
        async () => {
          await svc.refresh()
          const state = states[states.length - 1]
          expect(state?.kind === 'changes' && mark(state.changes)).toEqual(expected)
        },
        { timeout: timeout ?? 5000 },
      )
      const state = states[states.length - 1]
      return state?.kind === 'changes' ? mark(state.changes) : []
    },
  }
}

describe('ReviewService', () => {
  it("This turn lists what changed since the Developer's prompt", async () => {
    const r = await rig()
    r.write('a.txt', 'edited\n')
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('c.txt')
    expect(await r.listed('turn', [['c.txt', ['claude-1']]])).toEqual([['c.txt', ['claude-1']]])
  })

  it('the reply to a prompt comes after the turn base', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    r.write('d.txt')
    expect(await r.listed('turn', [['d.txt', []]])).toEqual([['d.txt', []]])
  })

  it("a file Claude's shell command changes is Claude's", async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    const bash = { tool_name: 'Bash', tool_use_id: 't1', session_id: 's1' }
    await r.svc.hook(KEY, { hook_event_name: 'PreToolUse', ...bash })
    r.write('e.txt')
    await r.svc.hook(KEY, { hook_event_name: 'PostToolUse', ...bash })
    expect(await r.listed('turn', [['e.txt', ['claude-1']]])).toEqual([['e.txt', ['claude-1']]])
  })

  it("a file a failing shell command changes is Claude's", async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    const bash = { tool_name: 'Bash', tool_use_id: 't2', session_id: 's1' }
    await r.svc.hook(KEY, { hook_event_name: 'PreToolUse', ...bash })
    r.write('h.txt')
    await r.svc.hook(KEY, { hook_event_name: 'PostToolUseFailure', ...bash })
    expect(await r.listed('turn', [['h.txt', ['claude-1']]])).toEqual([['h.txt', ['claude-1']]])
  })

  it("a file another program's tool changes is Claude's", async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    const mcp = { tool_name: 'mcp__files__write_file', tool_use_id: 'm1', session_id: 's1' }
    await r.svc.hook(KEY, { hook_event_name: 'PreToolUse', ...mcp })
    r.write('m.txt')
    await r.svc.hook(KEY, { hook_event_name: 'PostToolUse', ...mcp })
    expect(await r.listed('turn', [['m.txt', ['claude-1']]])).toEqual([['m.txt', ['claude-1']]])
  })

  it("a file another program's failing tool changes is Claude's", async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    const mcp = { tool_name: 'mcp__files__write_file', tool_use_id: 'm2', session_id: 's1' }
    await r.svc.hook(KEY, { hook_event_name: 'PreToolUse', ...mcp })
    r.write('n.txt')
    await r.svc.hook(KEY, { hook_event_name: 'PostToolUseFailure', ...mcp })
    expect(await r.listed('turn', [['n.txt', ['claude-1']]])).toEqual([['n.txt', ['claude-1']]])
  })

  it("a subagent's edit is Claude's", async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    r.write('g.txt')
    await r.svc.hook(KEY, post(join(r.repo, 'g.txt'), { agent_id: 'sub-1' }))
    expect(await r.listed('turn', [['g.txt', ['claude-1']]])).toEqual([['g.txt', ['claude-1']]])
  })

  it("in a Folder opened through a symlink, an edit named by the real path or the link is Claude's", async () => {
    const repo = makeRepo()
    const link = join(temp('bp-link-'), 'folder')
    symlinkSync(repo, link)
    const r = await rig({ repo: link })
    await r.svc.hook(KEY, prompt())
    r.write('real.txt')
    await r.svc.hook(KEY, post(join(realpathSync(repo), 'real.txt')))
    await r.claudeWrites('link.txt')
    expect(
      await r.listed('turn', [
        ['link.txt', ['claude-1']],
        ['real.txt', ['claude-1']],
      ]),
    ).toEqual([
      ['link.txt', ['claude-1']],
      ['real.txt', ['claude-1']],
    ])
  })

  it('a file changed without a hook is outside Claude', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    r.write('f.txt')
    expect(await r.listed('turn', [['f.txt', []]])).toEqual([['f.txt', []]])
  })

  it('names the file of a listed Change only, inside the Folder', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    r.write('f.txt')
    await r.listed('turn', [['f.txt', []]])
    expect(r.svc.fileOf('f.txt')).toBe(join(r.repo, 'f.txt'))
    expect(r.svc.fileOf('a.txt')).toBeUndefined()
    expect(r.svc.fileOf('../f.txt')).toBeUndefined()
    expect(r.svc.fileOf(join(r.repo, 'f.txt'))).toBeUndefined()
  })

  it("Claude Code's own prompts do not start a turn", async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('a.txt', 'changed\n')
    await r.svc.hook(KEY, prompt({ prompt: '<task-notification>\n<task-id>b1</task-id>' }))
    expect(await r.listed('turn', [['a.txt', ['claude-1']]])).toEqual([['a.txt', ['claude-1']]])
  })

  it('This session lists both turns', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('a.txt', 'changed\n')
    await r.svc.hook(KEY, { hook_event_name: 'Stop', session_id: 's1' })
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('b.txt')
    expect(
      await r.listed('session', [
        ['a.txt', ['claude-1']],
        ['b.txt', ['claude-1']],
      ]),
    ).toEqual([
      ['a.txt', ['claude-1']],
      ['b.txt', ['claude-1']],
    ])
    expect(await r.listed('turn', [['b.txt', ['claude-1']]])).toEqual([['b.txt', ['claude-1']]])
  })

  it("a path changed since Claude's turn is outside Claude in the later turn", async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('a.txt', 'claude\n')
    await r.svc.hook(KEY, prompt())
    r.write('a.txt', 'developer\n')
    expect(await r.listed('turn', [['a.txt', []]])).toEqual([['a.txt', []]])
    expect(await r.listed('session', [['a.txt', ['claude-1']]])).toEqual([['a.txt', ['claude-1']]])
  })

  it('a restart starts a new session', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('a.txt', 'claude\n')
    await r.svc.startSession('claude-1', 'k2')
    expect(await r.listed('session', [])).toEqual([])
    r.write('z.txt')
    await r.svc.hook(KEY, post(join(r.repo, 'z.txt')))
    expect(await r.listed('session', [['z.txt', []]])).toEqual([['z.txt', []]])
  })

  it('/clear keeps the session', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('a.txt', 'claude\n')
    await r.svc.hook(KEY, prompt({ session_id: 's2' }))
    expect(await r.listed('session', [['a.txt', ['claude-1']]])).toEqual([['a.txt', ['claude-1']]])
  })

  it('before the first prompt, This turn says so', async () => {
    const r = await rig()
    await vi.waitFor(() =>
      expect(r.last()).toEqual({
        kind: 'waiting',
        message: 'No prompt yet. Changes show here after your first prompt.',
      }),
    )
  })

  it('a git slower than the wait bound holds Claude back only up to it, says it is reading, and the review works once the snapshot lands', async () => {
    const fake = fakeGit()
    fake.set({ slow: true })
    const r = await rig({ start: false, git: fake.git, waitMs: WAIT_MS, timeoutMs: KILL_MS })
    let started = Date.now()
    await r.svc.startSession('claude-1', KEY)
    expect(Date.now() - started).toBeGreaterThanOrEqual(WAIT_MS - 5)
    expect(Date.now() - started).toBeLessThan(SLOW_MS)
    await vi.waitFor(() => expect(r.last()).toEqual(NO_PROMPT), { timeout: 300 })
    started = Date.now()
    await r.svc.hook(KEY, prompt())
    expect(Date.now() - started).toBeGreaterThanOrEqual(WAIT_MS - 5)
    expect(Date.now() - started).toBeLessThan(SLOW_MS)
    expect(r.last()).toEqual(READING)
    // The snapshots already started stay slow; the rest of the test need not be.
    fake.set({ slow: false })
    await vi.waitFor(
      () => expect(r.last()).toEqual({ kind: 'changes', range: 'turn', changes: [], note: LATE_TURN }),
      { timeout: 10_000 },
    )
    await r.claudeWrites('c.txt')
    expect(await r.listed('turn', [['c.txt', ['claude-1']]], 10_000)).toEqual([['c.txt', ['claude-1']]])
    r.svc.setView({ range: 'session', visible: false, tabId: null })
    await vi.waitFor(() => expect(r.last()).toMatchObject({ range: 'session', note: LATE_SESSION }))
  }, 30_000)

  it('bases read within the wait bound add no note', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('d.txt')
    await r.listed('turn', [['d.txt', ['claude-1']]])
    expect(r.last()).not.toHaveProperty('note')
    r.svc.setView({ range: 'session', visible: false, tabId: null })
    await vi.waitFor(() => expect(r.last()).toMatchObject({ range: 'session' }))
    expect(r.last()).not.toHaveProperty('note')
  })

  it("with a git slower than the wait bound, a file Claude's shell command writes is still Claude's", async () => {
    const fake = fakeGit()
    const r = await rig({ start: false, git: fake.git, waitMs: WAIT_MS, timeoutMs: KILL_MS })
    await r.svc.startSession('claude-1', KEY)
    await r.svc.hook(KEY, prompt())
    // A slow runner may outlast the wait bound, so the list may carry the late note.
    await vi.waitFor(() => expect(r.last()).toMatchObject({ kind: 'changes', range: 'turn', changes: [] }))
    // Git must be idle before it turns slow.
    await sleep(100)
    fake.set({ slow: true })
    const bash = { tool_name: 'Bash', tool_use_id: 't1', session_id: 's1' }
    const started = Date.now()
    await r.svc.hook(KEY, { hook_event_name: 'PreToolUse', ...bash })
    expect(Date.now() - started).toBeGreaterThanOrEqual(WAIT_MS - 5)
    expect(Date.now() - started).toBeLessThan(SLOW_MS)
    // The snapshot before the command has read the Folder, but is still running when the command ends.
    r.write('e.txt')
    fake.set({ slow: false })
    await r.svc.hook(KEY, { hook_event_name: 'PostToolUse', ...bash })
    expect(await r.listed('turn', [['e.txt', ['claude-1']]], 10_000)).toEqual([['e.txt', ['claude-1']]])
  }, 30_000)

  it('what Claude touches while the turn base is still read belongs to the new turn', async () => {
    const fake = fakeGit()
    const r = await rig({ git: fake.git, waitMs: WAIT_MS, timeoutMs: KILL_MS })
    // The session's own snapshots must finish before git turns slow.
    await sleep(300)
    fake.set({ slow: true })
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('b.txt')
    fake.set({ slow: false })
    expect(await r.listed('turn', [['b.txt', ['claude-1']]], 10_000)).toEqual([['b.txt', ['claude-1']]])
  }, 30_000)

  it('a late turn base is dropped when a newer Developer prompt arrived', async () => {
    const fake = fakeGit()
    const r = await rig({ git: fake.git, waitMs: WAIT_MS, timeoutMs: KILL_MS })
    await sleep(300)
    fake.set({ slow: true })
    await r.svc.hook(KEY, prompt())
    r.write('x.txt')
    // The second prompt's base reads the Folder once the first one lands, x.txt included.
    await r.svc.hook(KEY, prompt())
    fake.set({ slow: false })
    await vi.waitFor(
      () => expect(r.last()).toEqual({ kind: 'changes', range: 'turn', changes: [], note: LATE_TURN }),
      {
        timeout: 5000,
      },
    )
    await r.claudeWrites('c.txt')
    expect(await r.listed('turn', [['c.txt', ['claude-1']]], 5000)).toEqual([['c.txt', ['claude-1']]])
  }, 30_000)

  it('a base that lands late lists nothing in reverse while the next snapshot runs', async () => {
    const fake = fakeGit()
    fake.set({ slow: true })
    const r = await rig({ start: false, git: fake.git, waitMs: WAIT_MS, timeoutMs: KILL_MS })
    r.svc.setView({ range: 'session', visible: false, tabId: null })
    // The base waits behind the first refresh's snapshot, which has already read the Folder.
    await r.svc.startSession('claude-1', KEY)
    r.write('f.txt')
    await vi.waitFor(
      () => {
        r.svc.setView({ range: 'session', visible: false, tabId: null })
        expect(r.last()).not.toEqual(READING)
      },
      { timeout: 5000, interval: 20 },
    )
    expect(r.last()).toEqual({ kind: 'changes', range: 'session', changes: [], note: LATE_SESSION })
  }, 30_000)

  it('a git that hangs past the kill limit says so, and the review recovers, its base taken again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const fake = fakeGit()
      // The first refresh's snapshot, the session base and the refresh after it hang.
      fake.set({ hangs: 3 })
      const r = await rig({ start: false, git: fake.git, waitMs: 100, timeoutMs: 400 })
      r.svc.setView({ range: 'session', visible: false, tabId: null })
      const started = Date.now()
      await r.svc.startSession('claude-1', KEY)
      expect(Date.now() - started).toBeLessThan(350)
      await vi.waitFor(() => expect(r.last()).toEqual(READING))
      await vi.waitFor(() => expect(r.last()).toEqual(GIT_FAILED), { timeout: 3000 })
      expect(warn).toHaveBeenCalledWith('Review could not take the session base:', expect.anything())
      await vi.waitFor(
        async () => {
          await r.svc.refresh()
          expect(r.last()).toEqual({ kind: 'changes', range: 'session', changes: [], note: LATE_SESSION })
        },
        { timeout: 3000 },
      )
      await r.svc.hook(KEY, prompt())
      await r.claudeWrites('c.txt')
      // Every git call goes through the fake's shell and refreshes queue: a slow runner needs more than 1 s.
      expect(await r.listed('session', [['c.txt', ['claude-1']]], 10_000)).toEqual([['c.txt', ['claude-1']]])
      expect(await r.listed('turn', [['c.txt', ['claude-1']]], 10_000)).toEqual([['c.txt', ['claude-1']]])
    } finally {
      warn.mockRestore()
    }
  }, 30_000)

  it('a rev-parse that gives no answer says Git could not read the Folder, and opening is tried again until it works', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const fake = fakeGit()
      fake.set({ hangOpen: true })
      const started = Date.now()
      const r = await rig({ start: false, git: fake.git, openTimeoutMs: 200 })
      expect(Date.now() - started).toBeLessThan(1000)
      await vi.waitFor(() => expect(r.last()).toEqual(GIT_FAILED))
      await r.svc.refresh()
      await sleep(300)
      expect(r.last()).toEqual(GIT_FAILED)
      fake.set({ hangOpen: false })
      await vi.waitFor(
        async () => {
          await r.svc.refresh()
          expect(r.last()).toEqual({ kind: 'waiting', message: 'Changes show here once Claude starts.' })
        },
        { timeout: 3000 },
      )
      await r.svc.startSession('claude-1', KEY)
      await vi.waitFor(() => expect(r.last()).toEqual(NO_PROMPT))
      expect(r.states.some((s) => s.kind === 'no-git')).toBe(false)
    } finally {
      warn.mockRestore()
    }
  }, 30_000)

  it('a Folder outside Git explains that review needs Git, and replies at once', async () => {
    const r = await rig({ repo: temp('bp-plain-'), start: false })
    await vi.waitFor(() =>
      expect(r.last()).toEqual({
        kind: 'no-git',
        message: 'Review needs Git. This Folder is not a Git repository.',
      }),
    )
    await r.svc.startSession('claude-1', KEY)
    await r.svc.hook(KEY, prompt())
  })

  it('a refresh asked for while a snapshot runs comes once that snapshot is done', async () => {
    const fake = fakeGit()
    const r = await rig({ git: fake.git, waitMs: WAIT_MS, timeoutMs: KILL_MS })
    await r.svc.hook(KEY, prompt())
    expect(await r.listed('turn', [])).toEqual([])
    fake.set({ slow: true })
    const running = r.svc.refresh()
    // The snapshot has read the Folder, and runs SLOW_MS more.
    await sleep(300)
    r.write('late.txt')
    await r.svc.refresh()
    fake.set({ slow: false })
    await running
    await vi.waitFor(
      () => expect(r.last()).toMatchObject({ kind: 'changes', changes: [{ path: 'late.txt' }] }),
      { timeout: 3000 },
    )
  })

  it('refreshes asked for faster than a slow Folder lists its Changes still show the list', async () => {
    const fake = fakeGit()
    const r = await rig({ git: fake.git, waitMs: WAIT_MS, timeoutMs: KILL_MS })
    await r.svc.hook(KEY, prompt())
    expect(await r.listed('turn', [])).toEqual([])
    fake.set({ slowDiff: true })
    r.write('p.txt')
    // Like a poll on a Folder that Git reads slower than the poll comes.
    const asking = setInterval(() => void r.svc.refresh(), 50)
    try {
      await vi.waitFor(
        () => expect(r.last()).toMatchObject({ kind: 'changes', changes: [{ path: 'p.txt' }] }),
        { timeout: 3000 },
      )
    } finally {
      clearInterval(asking)
    }
  })

  it('polls only while the Changes pane is visible', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    r.svc.setView({ range: 'turn', visible: true, tabId: null })
    r.write('p.txt')
    await vi.waitFor(
      () =>
        expect(r.last()).toMatchObject({
          kind: 'changes',
          changes: [{ path: 'p.txt' }],
        }),
      { timeout: 1000 },
    )
    r.svc.setView({ range: 'turn', visible: false, tabId: null })
    await new Promise((resolve) => setTimeout(resolve, 100))
    r.write('q.txt')
    await new Promise((resolve) => setTimeout(resolve, 300))
    const state = r.last()
    expect(state.kind === 'changes' && state.changes.map((c) => c.path)).toEqual(['p.txt'])
  })

  it('sends only when the state changes', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    r.svc.setView({ range: 'turn', visible: true, tabId: null })
    await new Promise((resolve) => setTimeout(resolve, 100))
    const before = r.states.length
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(r.states.length - before).toBeLessThanOrEqual(1)
  })

  it('each Change names the sessions that made it', async () => {
    const r = await rig()
    await r.svc.startSession('claude-2', 'k2')
    await r.svc.hook(KEY, prompt())
    await r.svc.hook('k2', prompt())
    await r.claudeWrites('a.txt', 'one\n')
    r.write('b.txt')
    await r.svc.hook('k2', post(join(r.repo, 'b.txt')))
    r.svc.setView({ range: 'session', visible: false, tabId: 'claude-1' })
    await vi.waitFor(async () => {
      await r.svc.refresh()
      const state = r.last()
      expect(state.kind === 'changes' && mark(state.changes)).toEqual([
        ['a.txt', ['claude-1']],
        ['b.txt', ['claude-2']],
      ])
    })
  })

  it("the view chooses which session's turn is shown", async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('a.txt', 'one\n')
    await r.svc.startSession('claude-2', 'k2')
    await r.svc.hook('k2', prompt())
    r.write('b.txt')
    await r.svc.hook('k2', post(join(r.repo, 'b.txt')))
    const shows = async (tabId: string | null, expected: [string, string[]][]) => {
      r.svc.setView({ range: 'turn', visible: false, tabId })
      await vi.waitFor(async () => {
        await r.svc.refresh()
        const state = r.last()
        expect(state.kind === 'changes' && mark(state.changes)).toEqual(expected)
      })
    }
    await shows('claude-1', [
      ['a.txt', ['claude-1']],
      ['b.txt', ['claude-2']],
    ])
    await shows('claude-2', [['b.txt', ['claude-2']]])
    await shows(null, [['b.txt', ['claude-2']]])
    await shows('claude-9', [['b.txt', ['claude-2']]])
  })

  it('two sessions on one file overlap until one ends', async () => {
    const r = await rig()
    await r.svc.startSession('claude-2', 'k2')
    await r.svc.hook(KEY, prompt())
    await r.svc.hook('k2', prompt())
    r.write('notes.txt')
    await r.svc.hook(KEY, post(join(r.repo, 'notes.txt')))
    await r.svc.hook('k2', post(join(r.repo, 'notes.txt')))
    expect(r.overlaps.at(-1)).toEqual([
      { tabId: 'claude-1', others: ['claude-2'], paths: ['notes.txt'] },
      { tabId: 'claude-2', others: ['claude-1'], paths: ['notes.txt'] },
    ])
    r.svc.endSession('claude-2')
    expect(r.overlaps.at(-1)).toEqual([])
  })

  it('a cleared overlap goes from both sessions until one changes that file again', async () => {
    const r = await rig()
    await r.svc.startSession('claude-2', 'k2')
    await r.svc.hook(KEY, prompt())
    await r.svc.hook('k2', prompt())
    r.write('notes.txt')
    await r.svc.hook(KEY, post(join(r.repo, 'notes.txt')))
    await r.svc.hook('k2', post(join(r.repo, 'notes.txt')))
    r.svc.clearOverlap('claude-2')
    expect(r.overlaps.at(-1)).toEqual([])
    await r.svc.hook(KEY, post(join(r.repo, 'notes.txt')))
    expect(r.overlaps.at(-1)).toEqual([
      { tabId: 'claude-1', others: ['claude-2'], paths: ['notes.txt'] },
      { tabId: 'claude-2', others: ['claude-1'], paths: ['notes.txt'] },
    ])
  })

  it("an ended session's Changes keep its tab", async () => {
    const r = await rig()
    await r.svc.startSession('claude-2', 'k2')
    await r.svc.hook('k2', prompt())
    r.write('a.txt', 'two sessions\n')
    await r.svc.hook('k2', post(join(r.repo, 'a.txt')))
    r.svc.endSession('claude-2')
    expect(await r.listed('session', [['a.txt', ['claude-2']]])).toEqual([['a.txt', ['claude-2']]])
  })

  it('diff gives the patch, binary or none', async () => {
    const r = await rig()
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('t.txt', 'needle line\n')
    r.write('bin.dat', 'a\0b\0c')
    expect(
      await r.listed('turn', [
        ['bin.dat', []],
        ['t.txt', ['claude-1']],
      ]),
    ).toEqual([
      ['bin.dat', []],
      ['t.txt', ['claude-1']],
    ])
    expect(await r.svc.diff('t.txt')).toMatchObject({
      kind: 'text',
      byClaude: true,
    })
    const text = await r.svc.diff('t.txt')
    expect(text.kind === 'text' && text.patch).toContain('+needle line')
    expect(await r.svc.diff('bin.dat')).toEqual({ kind: 'binary' })
    expect(await r.svc.diff('a.txt')).toEqual({ kind: 'none' })
  })

  it('a session started while the Folder changes stays off the new Folder', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await rig({ start: false })
      const other = makeRepo()
      const started = r.svc.startSession('claude-1', KEY)
      await new Promise((resolve) => setTimeout(resolve, 1))
      const moved = r.svc.setFolder(other)
      await Promise.all([started, moved])
      r.svc.setView({ range: 'session', visible: true, tabId: null })
      await vi.waitFor(() =>
        expect(r.last()).toEqual({ kind: 'waiting', message: 'Changes show here once Claude starts.' }),
      )
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('every view change sends the state, even an unchanged one', async () => {
    const r = await rig()
    const view = { range: 'turn' as const, visible: false, tabId: null }
    r.svc.setView(view)
    await vi.waitFor(() => expect(r.states.length).toBeGreaterThan(0))
    const before = r.states.length
    r.svc.setView(view)
    await vi.waitFor(() => expect(r.states.length).toBeGreaterThan(before))
    const second = r.states.length
    r.svc.setView(view)
    await vi.waitFor(() => expect(r.states.length).toBeGreaterThan(second))
  })
})

/** A clone of a repository that gets commits of its own, as a pull's upstream. */
function cloned(): { upstream: string; repo: string } {
  const upstream = makeRepo()
  const repo = temp('bp-clone-')
  git(repo, 'clone', '-q', upstream, '.')
  return { upstream, repo }
}

function upstreamCommits(upstream: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(upstream, name), text)
  git(upstream, 'add', '-A')
  git(upstream, 'commit', '-q', '-m', 'upstream')
}

const pull = (repo: string, ...args: string[]): void =>
  git(repo, 'pull', '-q', '--rebase', ...args, 'origin', 'HEAD')

describe('ReviewService when Git brings in commits', () => {
  it("a pull with rebase lists none of the files it brought in, and keeps Claude's committed change", async () => {
    const { upstream, repo } = cloned()
    const r = await rig({ repo })
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('c.txt', 'claude\n')
    git(repo, 'add', 'c.txt')
    git(repo, 'commit', '-q', '-m', 'claude')
    await r.listed('turn', [['c.txt', ['claude-1']]])
    upstreamCommits(upstream, { 'a.txt': 'upstream\n', 'u.txt': 'new\n' })
    pull(repo)
    r.write('later.txt')
    const after: [string, string[]][] = [
      ['c.txt', ['claude-1']],
      ['later.txt', []],
    ]
    expect(await r.listed('turn', after)).toEqual(after)
    expect(await r.listed('session', after)).toEqual(after)
  })

  it('a commit and a pull between two snapshots still list only the change made before them', async () => {
    const { upstream, repo } = cloned()
    const r = await rig({ repo })
    await r.svc.hook(KEY, prompt())
    await r.claudeWrites('c.txt', 'claude\n')
    await r.listed('turn', [['c.txt', ['claude-1']]])
    git(repo, 'add', 'c.txt')
    git(repo, 'commit', '-q', '-m', 'claude')
    upstreamCommits(upstream, { 'u.txt': 'new\n' })
    pull(repo)
    r.write('later.txt')
    const after: [string, string[]][] = [
      ['c.txt', ['claude-1']],
      ['later.txt', []],
    ]
    expect(await r.listed('turn', after)).toEqual(after)
  })

  it("the Developer's uncommitted edit stays listed across a pull", async () => {
    const { upstream, repo } = cloned()
    const r = await rig({ repo })
    await r.svc.hook(KEY, prompt())
    r.write('a.txt', 'developer\n')
    await r.listed('turn', [['a.txt', []]])
    upstreamCommits(upstream, { 'u.txt': 'new\n' })
    pull(repo, '--autostash')
    r.write('later.txt')
    const after: [string, string[]][] = [
      ['a.txt', []],
      ['later.txt', []],
    ]
    expect(await r.listed('turn', after)).toEqual(after)
  })

  it('a pull Claude runs in a shell command lists none of the files it brought in', async () => {
    const { upstream, repo } = cloned()
    const r = await rig({ repo })
    await r.svc.startSession('claude-2', 'k2')
    await r.svc.hook(KEY, prompt())
    await r.svc.hook('k2', prompt())
    await r.svc.hook('k2', post(join(repo, 'a.txt')))
    upstreamCommits(upstream, { 'a.txt': 'upstream\n', 'u.txt': 'new\n' })
    const bash = { tool_name: 'Bash', tool_use_id: 'p1', session_id: 's1' }
    await r.svc.hook(KEY, { hook_event_name: 'PreToolUse', ...bash })
    pull(repo)
    await r.svc.hook(KEY, { hook_event_name: 'PostToolUse', ...bash })
    await r.claudeWrites('c.txt')
    expect(await r.listed('turn', [['c.txt', ['claude-1']]])).toEqual([['c.txt', ['claude-1']]])
    // The pull wrote a.txt, which claude-2 touched: no overlap, since claude-1 did not change it.
    await r.svc.idle()
    expect(r.overlaps.at(-1) ?? []).toEqual([])
  })

  it('a pull before a reopen stays out of This session after it', async () => {
    const ID = '674b2b9c-5835-491b-807f-a5479090089a'
    const kept = temp('bp-kept-')
    const { upstream, repo } = cloned()
    const first = await rig({ repo, kept })
    await first.svc.hook(KEY, prompt({ session_id: ID }))
    await first.claudeWrites('c.txt', 'claude\n')
    await first.listed('session', [['c.txt', ['claude-1']]])
    upstreamCommits(upstream, { 'u.txt': 'new\n' })
    pull(repo)
    first.write('later.txt')
    const after: [string, string[]][] = [
      ['c.txt', ['claude-1']],
      ['later.txt', []],
    ]
    await first.listed('session', after)
    first.svc.close()
    await first.svc.idle()
    const second = await rig({ repo, kept, resume: ID })
    expect(await second.listed('session', after)).toEqual(after)
  })
})

describe('ReviewService across a reopen', () => {
  const ID1 = '674b2b9c-5835-491b-807f-a5479090089a'
  const ID2 = '0f1e2d3c-4b5a-4968-8776-655443322110'

  async function firstRun(kept: string): Promise<Rig> {
    const r = await rig({ kept })
    await r.svc.hook(KEY, prompt({ session_id: ID1 }))
    await r.claudeWrites('b.txt')
    return r
  }

  it("a resumed session lists This session's Changes from before the reopen, still Claude's", async () => {
    const kept = temp('bp-kept-')
    const first = await firstRun(kept)
    first.svc.close()
    first.write('c.txt')
    const second = await rig({ repo: first.repo, kept, resume: ID1 })
    expect(
      await second.listed('session', [
        ['b.txt', ['claude-1']],
        ['c.txt', []],
      ]),
    ).toEqual([
      ['b.txt', ['claude-1']],
      ['c.txt', []],
    ])
    expect(second.last()).not.toEqual(NO_PROMPT)
    second.svc.setView({ range: 'turn', visible: false, tabId: null })
    await vi.waitFor(() => expect(second.last()).toEqual(NO_PROMPT))
  })

  it('after /clear, the newer conversation keeps the session', async () => {
    const kept = temp('bp-kept-')
    const first = await firstRun(kept)
    await first.svc.hook(KEY, prompt({ session_id: ID2 }))
    await first.claudeWrites('d.txt')
    first.svc.close()
    const second = await rig({ repo: first.repo, kept, resume: ID2 })
    expect(
      await second.listed('session', [
        ['b.txt', ['claude-1']],
        ['d.txt', ['claude-1']],
      ]),
    ).toEqual([
      ['b.txt', ['claude-1']],
      ['d.txt', ['claude-1']],
    ])
  })

  it('a closed tab keeps nothing for the next run', async () => {
    const kept = temp('bp-kept-')
    const first = await firstRun(kept)
    first.svc.endSession('claude-1')
    first.svc.close()
    const second = await rig({ repo: first.repo, kept, resume: ID1 })
    expect(await second.listed('session', [])).toEqual([])
  })

  it('a restart with a new conversation keeps nothing of the old one', async () => {
    const kept = temp('bp-kept-')
    const first = await firstRun(kept)
    await first.svc.startSession('claude-1', 'k2')
    first.svc.close()
    const second = await rig({ repo: first.repo, kept, resume: ID1 })
    expect(await second.listed('session', [])).toEqual([])
  })

  it("an index an earlier run writes late does not break the next run's snapshots", async () => {
    const kept = temp('bp-kept-')
    const first = await firstRun(kept)
    first.svc.endSession('claude-1')
    first.svc.close()
    // The earlier run's index, dated after the next run starts, so git trusts what it says. Its last add may
    // still run: its lock comes and goes, and the index itself only ever changes by a rename.
    const saved = temp('bp-saved-')
    for (const name of readdirSync(kept).filter((n) => n.startsWith('index') && !n.endsWith('.lock')))
      copyFileSync(join(kept, name), join(saved, name))
    writeFileSync(join(saved, '.date'), '')
    const later = Date.now() / 1000 + 60
    utimesSync(join(saved, '.date'), later, later)
    // The next run wipes the kept store, as nothing is kept, and its first add finds them written back.
    const fake = fakeGit()
    fake.set({ lateWrite: { from: saved, to: kept } })
    const second = await rig({ repo: first.repo, kept, resume: ID1, git: fake.git })
    second.write('e.txt')
    expect(await second.listed('session', [['e.txt', []]])).toEqual([['e.txt', []]])
  })

  it('a kept store the next run cannot wipe whole still opens', async () => {
    const kept = temp('bp-kept-')
    const first = await firstRun(kept)
    first.svc.endSession('claude-1')
    first.svc.close()
    // What a git an earlier run left running may still be writing: the wipe cannot remove it.
    const stuck = join(kept, 'objects', 'stuck')
    mkdirSync(stuck, { recursive: true })
    writeFileSync(join(stuck, 'object'), '')
    chmodSync(stuck, 0o500)
    try {
      const second = await rig({ repo: first.repo, kept, resume: ID1 })
      second.write('e.txt')
      expect(await second.listed('session', [['e.txt', []]])).toEqual([['e.txt', []]])
    } finally {
      chmodSync(stuck, 0o700)
    }
  })

  it('a Blueprint that does not hold the Folder keeps nothing', async () => {
    const first = await rig()
    await first.svc.hook(KEY, prompt({ session_id: ID1 }))
    await first.claudeWrites('b.txt')
    first.svc.close()
    const kept = temp('bp-kept-')
    const second = await rig({ repo: first.repo, kept, resume: ID1 })
    expect(await second.listed('session', [])).toEqual([])
  })
})
