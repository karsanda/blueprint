import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createReviewDir,
  GitTimeout,
  movedPaths,
  parseChanges,
  parseTreeDiff,
  SnapshotStore,
  writingSpan,
} from './git'

const dirs: string[] = []
/** A snapshot returns before its copy into the store ends, so cleanup waits for that. */
const stores: SnapshotStore[] = []
function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  await Promise.all(stores.splice(0).map((s) => s.idle()))
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function git(repo: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    },
  )
}

function makeRepo(): string {
  const repo = temp('bp-repo-')
  git(repo, 'init', '-q')
  writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n')
  writeFileSync(join(repo, 'b.txt'), 'alpha\nbeta\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'first')
  return repo
}

function blob(content: string | Buffer): string {
  const bytes = Buffer.from(content)
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
}

async function open(folder: string): Promise<SnapshotStore> {
  const store = await SnapshotStore.open(folder, temp('bp-store-'))
  if (!(store instanceof SnapshotStore)) throw new Error(`open failed: ${store.problem}`)
  stores.push(store)
  return store
}

function hangingGit(command = 'add'): { git: string; release(): void } {
  const dir = temp('bp-fake-git-')
  const hang = join(dir, 'hang')
  const program = join(dir, 'git')
  writeFileSync(hang, '')
  writeFileSync(
    program,
    `#!/bin/sh\nif [ "$1" = ${command} ] && [ -e '${hang}' ]; then exec sleep 5; fi\nexec git "$@"\n`,
  )
  chmodSync(program, 0o755)
  return { git: program, release: () => rmSync(hang) }
}

function lfsPointer(content: Buffer): string {
  const oid = createHash('sha256').update(content).digest('hex')
  return `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${content.length}\n`
}

function gitListing(repo: string): string[] {
  return readdirSync(join(repo, '.git'), { recursive: true }).map(String).toSorted()
}

function bytesUnder(dir: string): number {
  let total = 0
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (e.isFile()) total += statSync(join(e.parentPath, e.name)).size
  }
  return total
}

function objectFiles(repo: string): string[] {
  const out: string[] = []
  const walk = (dir: string, rel: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name), `${rel}${e.name}/`)
      else out.push(`${rel}${e.name}`)
    }
  }
  walk(join(repo, '.git', 'objects'), '')
  return out.toSorted()
}

describe('SnapshotStore', () => {
  it('lists a changed, a new and a deleted file', async () => {
    const repo = makeRepo()
    const store = await open(repo)
    const before = await store.snapshot()
    writeFileSync(join(repo, 'a.txt'), 'ONE\ntwo\n')
    writeFileSync(join(repo, 'new.txt'), 'x\n')
    rmSync(join(repo, 'b.txt'))
    const after = await store.snapshot()
    expect(await store.changes(before, after)).toEqual([
      { path: 'a.txt', id: blob('ONE\ntwo\n'), kind: 'modified', added: 1, removed: 1, binary: false },
      { path: 'b.txt', id: blob('alpha\nbeta\n'), kind: 'deleted', added: 0, removed: 2, binary: false },
      { path: 'new.txt', id: blob('x\n'), kind: 'added', added: 1, removed: 0, binary: false },
    ])
  })

  it('a file that changes again with the same counts gets a new id', async () => {
    const repo = makeRepo()
    const store = await open(repo)
    const base = await store.snapshot()
    writeFileSync(join(repo, 'a.txt'), 'foo\ntwo\n')
    const first = (await store.changes(base, await store.snapshot()))[0]
    writeFileSync(join(repo, 'a.txt'), 'bar\ntwo\n')
    const second = (await store.changes(base, await store.snapshot()))[0]
    expect(second).toMatchObject({ path: 'a.txt', added: 1, removed: 1, id: blob('bar\ntwo\n') })
    expect(second?.id).not.toBe(first?.id)
  })

  it('writes nothing into the repository', async () => {
    const repo = makeRepo()
    const store = await open(repo)
    const objects = objectFiles(repo)
    const indexTime = statSync(join(repo, '.git', 'index')).mtimeMs
    await store.snapshot()
    writeFileSync(join(repo, 'a.txt'), 'ONE\ntwo\n')
    const status = git(repo, '--no-optional-locks', 'status', '--porcelain')
    await store.snapshot()
    expect(objectFiles(repo)).toEqual(objects)
    expect(statSync(join(repo, '.git', 'index')).mtimeMs).toBe(indexTime)
    expect(git(repo, '--no-optional-locks', 'status', '--porcelain')).toBe(status)
  })

  it('counts untracked files and skips ignored ones', async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, '.gitignore'), 'ignored/\n')
    git(repo, 'add', '.gitignore')
    git(repo, 'commit', '-q', '-m', 'ignore')
    const store = await open(repo)
    const before = await store.snapshot()
    mkdirSync(join(repo, 'ignored'))
    writeFileSync(join(repo, 'ignored', 'x'), 'x\n')
    writeFileSync(join(repo, 'untracked.txt'), 'u\n')
    const after = await store.snapshot()
    expect((await store.changes(before, after)).map((c) => c.path)).toEqual(['untracked.txt'])
  })

  it('a Folder inside a repository sees only its own files, relative to it, Git LFS files included', async () => {
    const repo = makeRepo()
    mkdirSync(join(repo, 'sub'))
    writeFileSync(join(repo, '.gitattributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n')
    writeFileSync(join(repo, 'sub', 'x.txt'), 'x\n')
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', 'sub')
    const store = await open(join(repo, 'sub'))
    const before = await store.snapshot()
    writeFileSync(join(repo, 'sub', 'x.txt'), 'y\n')
    writeFileSync(join(repo, 'sub', 'y.bin'), 'stored with Git LFS\n')
    writeFileSync(join(repo, 'a.txt'), 'ONE\ntwo\n')
    writeFileSync(join(repo, 'top.bin'), 'outside the Folder\n')
    const after = await store.snapshot()
    expect((await store.changes(before, after)).map((c) => c.path)).toEqual(['x.txt', 'y.bin'])
  })

  it('paths with spaces and non-ASCII letters come through', async () => {
    const repo = makeRepo()
    const store = await open(repo)
    const before = await store.snapshot()
    writeFileSync(join(repo, 'a file ü.txt'), 'x\n')
    const after = await store.snapshot()
    expect((await store.changes(before, after)).map((c) => c.path)).toEqual(['a file ü.txt'])
  })

  it('marks a binary file', async () => {
    const repo = makeRepo()
    const store = await open(repo)
    const before = await store.snapshot()
    writeFileSync(join(repo, 'bin.dat'), Buffer.from([0, 1, 2, 0, 3]))
    const after = await store.snapshot()
    expect(await store.changes(before, after)).toEqual([
      {
        path: 'bin.dat',
        id: blob(Buffer.from([0, 1, 2, 0, 3])),
        kind: 'added',
        added: 0,
        removed: 0,
        binary: true,
      },
    ])
  })

  it('diff of a path with brackets shows that file only', async () => {
    const repo = makeRepo()
    const store = await open(repo)
    const before = await store.snapshot()
    mkdirSync(join(repo, 'app', '[id]'), { recursive: true })
    mkdirSync(join(repo, 'app', 'i'))
    writeFileSync(join(repo, 'app', '[id]', 'page.tsx'), 'bracketed\n')
    writeFileSync(join(repo, 'app', 'i', 'page.tsx'), 'plain\n')
    const after = await store.snapshot()
    const patch = await store.diff(before, after, 'app/[id]/page.tsx')
    expect(patch).toContain('\n+bracketed\n')
    expect(patch).not.toContain('plain')
  })

  it('inherited pathspec settings change neither the snapshot nor the one-file diff', async () => {
    const repo = makeRepo()
    const names = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS'] as const
    const saved = names.map((name) => process.env[name])
    for (const name of names) process.env[name] = '1'
    try {
      const store = await open(repo)
      const before = await store.snapshot()
      mkdirSync(join(repo, 'app', '[id]'), { recursive: true })
      mkdirSync(join(repo, 'app', 'i'))
      writeFileSync(join(repo, 'app', '[id]', 'page.tsx'), 'bracketed\n')
      writeFileSync(join(repo, 'app', 'i', 'page.tsx'), 'plain\n')
      const after = await store.snapshot()
      const patch = await store.diff(before, after, 'app/[id]/page.tsx')
      expect(patch).toContain('\n+bracketed\n')
      expect(patch).not.toContain('plain')
    } finally {
      names.forEach((name, i) => {
        const value = saved[i]
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      })
    }
  })

  it('snapshots run one at a time', async () => {
    const repo = makeRepo()
    const store = await open(repo)
    const all = Promise.all([1, 2, 3, 4, 5].map(() => store.snapshot()))
    expect(store.busy).toBe(true)
    expect(await all).toHaveLength(5)
    expect(store.busy).toBe(false)
  })

  it('a git that hangs is stopped after the kill limit, and frees the store for the next snapshot', async () => {
    const repo = makeRepo()
    const fake = hangingGit()
    const store = await SnapshotStore.open(repo, temp('bp-store-'), { git: fake.git, timeoutMs: 200 })
    if (!(store instanceof SnapshotStore)) throw new Error(`open failed: ${store.problem}`)
    stores.push(store)
    const started = Date.now()
    await expect(store.snapshot()).rejects.toThrow('git add gave no answer in 200 ms')
    expect(Date.now() - started).toBeLessThan(1000)
    expect(store.busy).toBe(false)
    fake.release()
    expect(await store.snapshot()).toMatch(/^[0-9a-f]{40}$/)
  })

  it('content only a dangling blob of the repository held still compares after git gc prunes it', async () => {
    const repo = makeRepo()
    const store = await open(repo)
    const before = await store.snapshot()
    // Staged, then unstaged: the repository keeps this content only as a dangling blob.
    const content = 'kept only as a dangling blob\n'
    writeFileSync(join(repo, 'c.txt'), content)
    git(repo, 'add', 'c.txt')
    git(repo, 'reset', '-q', '--', 'c.txt')
    const after = await store.snapshot()
    // The copy runs once the tree is known, before the next snapshot.
    await store.idle()
    git(repo, 'gc', '-q', '--prune=now')
    expect(() => git(repo, 'cat-file', '-e', blob(content))).toThrow(/Command failed/)
    expect((await store.changes(before, after)).map((c) => c.path)).toEqual(['c.txt'])
    expect(await store.diff(before, after, 'c.txt')).toContain('+kept only as a dangling blob')
  })

  it('a repository with no commits works, Git LFS files included', async () => {
    const repo = temp('bp-repo-')
    git(repo, 'init', '-q')
    writeFileSync(join(repo, '.gitattributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n')
    writeFileSync(join(repo, 'a.txt'), 'one\n')
    const store = await open(repo)
    const before = await store.snapshot()
    writeFileSync(join(repo, 'new.txt'), 'x\n')
    writeFileSync(join(repo, 'new.bin'), 'stored with Git LFS\n')
    const after = await store.snapshot()
    expect((await store.changes(before, after)).map((c) => c.path)).toEqual(['new.bin', 'new.txt'])
  })

  it('open gives up on a rev-parse that gives no answer, without calling the Folder outside Git', async () => {
    const repo = makeRepo()
    const fake = hangingGit('rev-parse')
    const started = Date.now()
    await expect(
      SnapshotStore.open(repo, temp('bp-store-'), { git: fake.git, openTimeoutMs: 200 }),
    ).rejects.toBeInstanceOf(GitTimeout)
    expect(Date.now() - started).toBeLessThan(1000)
    fake.release()
    expect(await SnapshotStore.open(repo, temp('bp-store-'), { git: fake.git })).toBeInstanceOf(SnapshotStore)
  })

  it('open reports a Folder outside any repository, and missing Git', async () => {
    const plain = temp('bp-plain-')
    expect(await SnapshotStore.open(plain, temp('bp-store-'))).toEqual({ problem: 'not-a-repo' })
    const repo = makeRepo()
    expect(await SnapshotStore.open(repo, temp('bp-store-'), { git: '/nonexistent/git' })).toEqual({
      problem: 'no-git',
    })
  })
})

describe("SnapshotStore with the Developer's git config", () => {
  it('snapshots leave .git as it was, and run no daemon or hook of the repository', async () => {
    const repo = makeRepo()
    const marks = temp('bp-marks-')
    git(repo, 'config', 'core.fsmonitor', 'true')
    git(repo, 'config', 'core.splitIndex', 'true')
    const hook = join(repo, '.git', 'hooks', 'post-index-change')
    writeFileSync(hook, `#!/bin/sh\ntouch '${join(marks, 'hook')}'\n`)
    chmodSync(hook, 0o755)
    const before = gitListing(repo)
    const store = await open(repo)
    const first = await store.snapshot()
    writeFileSync(join(repo, 'a.txt'), 'ONE\ntwo\n')
    const second = await store.snapshot()
    expect((await store.changes(first, second)).map((c) => c.path)).toEqual(['a.txt'])
    expect(gitListing(repo)).toEqual(before)
    expect(existsSync(join(marks, 'hook'))).toBe(false)
  })

  it('files stored with Git LFS are listed by their pointer: its filter never runs, and their content is not copied', async () => {
    const repo = makeRepo()
    const marks = temp('bp-marks-')
    writeFileSync(join(repo, '.gitattributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n')
    const content = randomBytes(2_000_000)
    // The repository holds the pointer, as after a commit through git-lfs.
    writeFileSync(join(repo, 'asset.bin'), lfsPointer(content))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', 'lfs')
    writeFileSync(join(repo, 'asset.bin'), content)
    // Stand-ins for git-lfs, which writes each file it cleans into .git/lfs/objects.
    git(repo, 'config', 'filter.lfs.clean', `touch '${join(marks, 'clean')}' && cat`)
    git(repo, 'config', 'filter.lfs.process', `touch '${join(marks, 'process')}'`)
    git(repo, 'config', 'filter.lfs.required', 'true')
    const before = gitListing(repo)
    const storeDir = temp('bp-store-')
    const store = await SnapshotStore.open(repo, storeDir)
    if (!(store instanceof SnapshotStore)) throw new Error(`open failed: ${store.problem}`)
    stores.push(store)
    const first = await store.snapshot()
    expect(readdirSync(marks)).toEqual([])
    expect(gitListing(repo)).toEqual(before)
    expect(bytesUnder(join(storeDir, 'objects'))).toBeLessThan(64 * 1024)
    writeFileSync(join(repo, 'asset.bin'), randomBytes(2_000_000))
    writeFileSync(join(repo, 'a.txt'), 'ONE\ntwo\n')
    const second = await store.snapshot()
    expect((await store.changes(first, second)).map((c) => [c.path, c.binary])).toEqual([
      ['a.txt', false],
      ['asset.bin', true],
    ])
    expect(await store.diff(first, second, 'asset.bin')).toContain('Binary files')
    expect(readdirSync(marks)).toEqual([])
    expect(gitListing(repo)).toEqual(before)
    expect(bytesUnder(join(storeDir, 'objects'))).toBeLessThan(64 * 1024)
  })

  it("a Git LFS file's pointer is the one Git LFS writes, and a removed one is listed as deleted", async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, '.gitattributes'), '*.bin filter=lfs diff=lfs merge=lfs -text\n')
    const content = randomBytes(100_000)
    writeFileSync(join(repo, 'asset.bin'), lfsPointer(content))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', 'lfs')
    // Checked out as git-lfs leaves it: the content in the file, the pointer in the repository.
    writeFileSync(join(repo, 'asset.bin'), content)
    const storeDir = temp('bp-store-')
    const store = await SnapshotStore.open(repo, storeDir)
    if (!(store instanceof SnapshotStore)) throw new Error(`open failed: ${store.problem}`)
    const first = await store.snapshot()
    const head = git(repo, 'rev-parse', 'HEAD^{tree}').trim()
    expect(await store.changes(head, first)).toEqual([])
    rmSync(join(repo, 'asset.bin'))
    const second = await store.snapshot()
    expect((await store.changes(first, second)).map((c) => [c.path, c.kind])).toEqual([
      ['asset.bin', 'deleted'],
    ])
  })

  it('a file with mixed line endings snapshots under core.autocrlf=input and core.safecrlf=true', async () => {
    const repo = makeRepo()
    git(repo, 'config', 'core.autocrlf', 'input')
    git(repo, 'config', 'core.safecrlf', 'true')
    const store = await open(repo)
    const before = await store.snapshot()
    writeFileSync(join(repo, 'mixed.txt'), 'one\r\ntwo\n')
    const after = await store.snapshot()
    expect((await store.changes(before, after)).map((c) => c.path)).toEqual(['mixed.txt'])
  })

  it('diff shows plain added and removed lines with an external diff tool and no prefixes set', async () => {
    const repo = makeRepo()
    git(repo, 'config', 'diff.external', '/bin/false')
    git(repo, 'config', 'diff.noprefix', 'true')
    const store = await open(repo)
    const before = await store.snapshot()
    writeFileSync(join(repo, 'a.txt'), 'ONE\ntwo\n')
    const after = await store.snapshot()
    const patch = await store.diff(before, after, 'a.txt')
    expect(patch).toContain('\n-one\n')
    expect(patch).toContain('\n+ONE\n')
  })
})

describe('parseChanges', () => {
  it('reads the -z outputs, with the new blob as the id, or the old one for a deleted file', () => {
    const [old, now, none] = ['a', 'b', '0'].map((c) => c.repeat(40))
    const raw = [
      `:100644 100644 ${old} ${now} M`,
      'a.txt',
      `:000000 100644 ${none} ${now} A`,
      'b c.txt',
      `:100644 000000 ${old} ${none} D`,
      'gone.txt',
      '',
    ].join('\0')
    const numstat = ['1\t1\ta.txt', '-\t-\tb c.txt', '0\t3\tgone.txt', ''].join('\0')
    expect(parseChanges(raw, numstat)).toEqual([
      { path: 'a.txt', id: now, kind: 'modified', added: 1, removed: 1, binary: false },
      { path: 'b c.txt', id: now, kind: 'added', added: 0, removed: 0, binary: true },
      { path: 'gone.txt', id: old, kind: 'deleted', added: 0, removed: 3, binary: false },
    ])
  })
})

/** HEAD's reflog, newest first, as `git log -g --format=%H%x09%gs` prints it. */
const reflog = (...steps: [string, string][]): string => steps.map(([h, s]) => `${h}\t${s}`).join('\n')

describe('writingSpan', () => {
  it('a move of only commits writes nothing', () => {
    const log = reflog(['c2', 'commit: two'], ['c1', 'commit (amend): one'], ['c0', 'commit: zero'])
    expect(writingSpan(log, 'c0', 'c2')).toBe(undefined)
  })

  it('a pull with rebase spans its steps, less the commit before it', () => {
    const log = reflog(
      ['r2', 'pull --rebase (finish): returning to refs/heads/main'],
      ['r2', 'pull --rebase (pick): mine'],
      ['u1', 'pull --rebase (start): checkout u1'],
      ['c1', 'commit: mine'],
      ['c0', 'clone: from upstream'],
    )
    expect(writingSpan(log, 'c0', 'r2')).toEqual({ from: 'c1', to: 'r2' })
  })

  it('a commit after a checkout stays out of the span', () => {
    const log = reflog(
      ['c2', 'commit: after'],
      ['b1', 'checkout: moving from main to b'],
      ['c0', 'commit: zero'],
    )
    expect(writingSpan(log, 'c0', 'c2')).toEqual({ from: 'c0', to: 'b1' })
  })

  it("a merge's commit writes files", () => {
    const log = reflog(['m1', 'commit (merge): Merge b'], ['c0', 'commit: zero'])
    expect(writingSpan(log, 'c0', 'm1')).toEqual({ from: 'c0', to: 'm1' })
  })

  it('a reflog that does not reach the old HEAD gives the whole move', () => {
    expect(writingSpan(reflog(['c2', 'commit: two']), 'c0', 'c2')).toEqual({ from: 'c0', to: 'c2' })
    expect(writingSpan('', 'c0', 'c2')).toEqual({ from: 'c0', to: 'c2' })
  })
})

/** `git diff-tree -r -z --raw` output: path, old mode, new mode, old blob, new blob. */
const treeDiff = (...rows: [string, string, string, string, string][]): string =>
  rows.map(([path, m1, m2, b1, b2]) => `:${m1} ${m2} ${b1} ${b2} M\0${path}\0`).join('')

describe('movedPaths', () => {
  const none = '0'.repeat(40)
  const [a, b, c] = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)]

  it('keeps a path whose snapshot went from the old HEAD to the new one, also when it was added', () => {
    const rows = treeDiff(['x', '100644', '100644', a, b], ['new', '000000', '100644', none, c])
    expect(movedPaths(parseTreeDiff(rows), parseTreeDiff(rows))).toEqual([
      { path: 'x', from: { mode: '100644', blob: a }, to: { mode: '100644', blob: b } },
      { path: 'new', to: { mode: '100644', blob: c } },
    ])
  })

  it('leaves a path that was changed before the move, or changed again after it', () => {
    const snaps = parseTreeDiff(
      treeDiff(['before', '100644', '100644', c, b], ['after', '100644', '100644', a, c]),
    )
    const heads = parseTreeDiff(
      treeDiff(['before', '100644', '100644', a, b], ['after', '100644', '100644', a, b]),
    )
    expect(movedPaths(snaps, heads)).toEqual([])
  })
})

describe('createReviewDir', () => {
  it('clears runs whose process is gone', () => {
    const base = temp('bp-user-')
    const old = join(base, 'review-999999999-old')
    const live = join(base, `review-${process.pid}-live`)
    const other = join(base, 'other')
    for (const d of [old, live, other]) mkdirSync(d)
    const review = createReviewDir(base)
    expect(existsSync(old)).toBe(false)
    expect(existsSync(live)).toBe(true)
    expect(existsSync(other)).toBe(true)
    expect(review.dir.startsWith(join(base, `review-${process.pid}-`))).toBe(true)
    expect(statSync(review.dir).mode & 0o777).toBe(0o700)
    review.remove()
    expect(() => review.remove()).not.toThrow()
    expect(existsSync(review.dir)).toBe(false)
  })

  it('a Git still writing into the dir does not make its removal throw', async () => {
    const base = temp('bp-user-')
    const review = createReviewDir(base)
    // Enough files that the removal takes a while.
    for (let i = 0; i < 2000; i++) writeFileSync(join(review.dir, `f${i}`), '')
    // Like a snapshot's git at quit: each temp file it makes recreates the folders that lead to it.
    const writer = spawn(
      process.execPath,
      [
        '-e',
        `const fs = require('node:fs'), path = require('node:path')
         const pack = path.join(process.argv[1], 'objects', 'pack'), end = Date.now() + 300
         for (let i = 0; Date.now() < end; i++) {
           fs.mkdirSync(pack, { recursive: true })
           fs.writeFileSync(path.join(pack, 'tmp_' + i), '')
           if (i === 0) process.stdout.write('writing')
         }`,
        review.dir,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    )
    const exited = new Promise((resolve) => writer.once('exit', resolve))
    await new Promise((resolve) => writer.stdout.once('data', resolve))
    try {
      // A dir the git leaves is cleared at the next start (test above).
      expect(() => review.remove()).not.toThrow()
    } finally {
      await exited
    }
  })
})
