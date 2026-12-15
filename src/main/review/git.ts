import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  type Stats,
  writeFileSync,
} from 'node:fs'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Change } from '../../shared/api'

export type GitChange = Omit<Change, 'by'>
export type GitProblem = 'no-git' | 'not-a-repo'

/** A tree of the Folder, and its place in the order the store took them: 1 for the first. */
export interface Snapshot {
  tree: string
  seq: number
}

/** One path Git wrote when HEAD moved: `from` and `to` are absent for a file that did not exist. */
interface Moved {
  path: string
  from?: IndexEntry
  to?: IndexEntry
}

/** A mode of zeros: no file on that side. */
const treeEntry = (mode: string, blob: string): IndexEntry | undefined =>
  /^0+$/.test(mode) ? undefined : { mode, blob }

type TreeDiff = Map<string, { from?: IndexEntry; to?: IndexEntry }>

/** A step of HEAD's reflog that only records a commit: it writes no file. A merge's commit is no such step. */
const COMMIT_STEP = /^commit(?: \((?:initial|amend)\))?:/

/**
 * The part of HEAD's move from `from` to `to` in which Git may have written files: the reflog's steps
 * between them, less the commits at either end. Undefined when every step is a commit. When the reflog does
 * not reach `from`, the whole move.
 */
export function writingSpan(
  reflog: string,
  from: string,
  to: string,
): { from: string; to: string } | undefined {
  // Newest first: the commit HEAD named after the step, a tab, the step's subject.
  const steps: { head: string; subject: string }[] = []
  let reached = false
  for (const line of reflog.split('\n')) {
    const tab = line.indexOf('\t')
    if (tab < 0) continue
    const head = line.slice(0, tab)
    if (head === from && steps.length > 0) {
      reached = true
      break
    }
    steps.push({ head, subject: line.slice(tab + 1) })
  }
  if (!reached || steps[0]?.head !== to) return { from, to }
  // Oldest first, each with the HEAD before it.
  const ordered = steps
    .toReversed()
    .map((step, i, all) => ({ ...step, before: i === 0 ? from : all[i - 1].head }))
  let first = 0
  while (first < ordered.length && COMMIT_STEP.test(ordered[first].subject)) first++
  if (first === ordered.length) return undefined
  let last = ordered.length - 1
  while (COMMIT_STEP.test(ordered[last].subject)) last--
  return { from: ordered[first].before, to: ordered[last].head }
}

/** Parses `git diff-tree -r -z --raw --no-abbrev` into each path's old and new entry. */
export function parseTreeDiff(raw: string): TreeDiff {
  const entries: TreeDiff = new Map()
  const tokens = raw.split('\0')
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    // `:<old mode> <new mode> <old blob> <new blob> <status>`, then the path.
    const [oldMode, newMode, oldBlob, newBlob] = tokens[i].replace(/^:/, '').split(' ')
    const path = tokens[i + 1]
    if (!path || !oldMode || !newMode || !oldBlob || !newBlob) continue
    entries.set(path, { from: treeEntry(oldMode, oldBlob), to: treeEntry(newMode, newBlob) })
  }
  return entries
}

const sameEntry = (a: IndexEntry | undefined, b: IndexEntry | undefined): boolean =>
  a === undefined || b === undefined ? a === b : a.mode === b.mode && a.blob === b.blob

/**
 * The paths Git wrote between two snapshots as HEAD moved, by a pull, a rebase or a checkout: each went from
 * the old HEAD's content to the new HEAD's. A commit writes no file, and a file changed but not committed
 * matches neither HEAD, so neither counts.
 */
export function movedPaths(snapshots: TreeDiff, heads: TreeDiff): Moved[] {
  const moved: Moved[] = []
  for (const [path, snap] of snapshots) {
    const head = heads.get(path)
    if (head && sameEntry(snap.from, head.from) && sameEntry(snap.to, head.to)) moved.push({ path, ...snap })
  }
  return moved
}

const KINDS: Record<string, GitChange['kind']> = { A: 'added', D: 'deleted', M: 'modified', T: 'modified' }

export function parseChanges(raw: string, numstat: string): GitChange[] {
  const counts = new Map<string, { added: number; removed: number; binary: boolean }>()
  for (const record of numstat.split('\0')) {
    const [added, removed, ...rest] = record.split('\t')
    const path = rest.join('\t')
    if (!path) continue
    const binary = added === '-' && removed === '-'
    counts.set(path, { added: binary ? 0 : Number(added), removed: binary ? 0 : Number(removed), binary })
  }
  const tokens = raw.split('\0')
  const changes: GitChange[] = []
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    // `:<old mode> <new mode> <old blob> <new blob> <status>`, then the path.
    const [, , oldBlob, newBlob, status] = tokens[i].split(' ')
    const kind = status === undefined ? undefined : KINDS[status]
    const path = tokens[i + 1]
    const id = kind === 'deleted' ? oldBlob : newBlob
    if (!kind || !path || !id) continue
    changes.push({ path, id, kind, ...(counts.get(path) ?? { added: 0, removed: 0, binary: false }) })
  }
  return changes
}

function errorCode(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : undefined
}

/** Keeps git from writing into the Developer's repository or running its hooks; LFS files diff as binary. */
const ISOLATING_CONFIG: [string, string][] = [
  ['core.fsmonitor', 'false'],
  ['core.splitIndex', 'false'],
  ['core.hooksPath', '/dev/null'],
  ['gc.auto', '0'],
  // With `core.autocrlf`, `true` refuses a file with mixed line endings. It only checks; it never writes.
  ['core.safecrlf', 'false'],
  ['diff.lfs.binary', 'true'],
]

/** Git LFS's filter would write each file into `.git/lfs`; syncLfs records their pointers instead. */
const NOT_LFS = ':(exclude,attr:filter=lfs)'
const LFS = ':(attr:filter=lfs)'
const NO_LFS_FILTER = [
  '-c',
  'filter.lfs.process=',
  '-c',
  'filter.lfs.clean=',
  '-c',
  'filter.lfs.smudge=',
  '-c',
  'filter.lfs.required=false',
]

function lfsPointer(sha256: string, size: number): string {
  return `version https://git-lfs.github.com/spec/v1\noid sha256:${sha256}\nsize ${size}\n`
}

function sha256Of(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(file)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
  })
}

interface IndexEntry {
  mode: string
  blob: string
}

function parseStaged(raw: string): Map<string, IndexEntry> {
  const entries = new Map<string, IndexEntry>()
  for (const record of raw.split('\0')) {
    const tab = record.indexOf('\t')
    const [mode, blob, stage] = record.slice(0, tab).split(' ')
    if (tab >= 0 && mode && blob && stage === '0') entries.set(record.slice(tab + 1), { mode, blob })
  }
  return entries
}

/**
 * Pathspec settings inherited from Blueprint's environment are off: the add needs pathspec magic, and the
 * one-file diff turns on `--literal-pathspecs` itself.
 */
function gitEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_LITERAL_PATHSPECS: '0',
    GIT_GLOB_PATHSPECS: '0',
    GIT_NOGLOB_PATHSPECS: '0',
    GIT_ICASE_PATHSPECS: '0',
    GIT_CONFIG_COUNT: String(ISOLATING_CONFIG.length),
    ...extra,
  }
  ISOLATING_CONFIG.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = key
    env[`GIT_CONFIG_VALUE_${i}`] = value
  })
  return env
}

/** Only a hung git takes this long: ReviewService bounds its own wait, and a slow snapshot may finish. */
const TIMEOUT_MS = 300_000
/** `rev-parse` reads no working files, and the window waits for it. */
const OPEN_TIMEOUT_MS = 8000
/** A snapshot that HEAD moved under is taken again, this many times at most. */
const HEAD_TRIES = 3
/** How far back HEAD's reflog is read for the steps of one move. */
const REFLOG_STEPS = 200

export class GitTimeout extends Error {
  override name = 'GitTimeout'
}

function run(
  git: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  input?: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(git, args, { cwd, env, encoding: 'utf8', maxBuffer: 1 << 30 }, (error, stdout) => {
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(stdout)
    })
    if (input !== undefined) child.stdin?.end(input)
    // Gives up at once, even on a git that does not end when killed, so nothing waits on it any longer.
    const timer = setTimeout(() => {
      child.kill()
      const command = args.find((arg) => !arg.startsWith('-'))
      reject(new GitTimeout(`git ${command} gave no answer in ${timeoutMs} ms`))
    }, timeoutMs)
  })
}

/**
 * Uses its own index and object store, so the Developer's repository is never written, only read through
 * GIT_ALTERNATE_OBJECT_DIRECTORIES.
 */
export class SnapshotStore {
  private chain: Promise<unknown> = Promise.resolve()
  private running = 0
  private readonly lfsPointers = new Map<
    string,
    { size: number; mtimeMs: number; ino: number; blob: string }
  >()
  private readonly repoEnv = gitEnv()
  private readonly copied = new Set<string>()
  private seq = 0
  private last: { tree: string; head?: string } | undefined
  /** What Git wrote as HEAD moved, each under the seq of the snapshot that first held it. */
  private readonly moves: { seq: number; paths: Moved[] }[] = []

  private constructor(
    private readonly folder: string,
    private readonly git: string,
    private readonly env: NodeJS.ProcessEnv,
    private readonly timeoutMs: number,
    private readonly top: string,
    private readonly storeDir: string,
  ) {}

  static async open(
    folder: string,
    storeDir: string,
    {
      git = 'git',
      timeoutMs = TIMEOUT_MS,
      openTimeoutMs = OPEN_TIMEOUT_MS,
      keep = false,
    }: { git?: string; timeoutMs?: number; openTimeoutMs?: number; keep?: boolean } = {},
  ): Promise<SnapshotStore | { problem: GitProblem }> {
    let objects: string
    let top: string
    try {
      const args = ['rev-parse', '--path-format=absolute', '--git-path', 'objects', '--show-toplevel']
      const [objectsLine = '', topLine = ''] = (await run(git, args, folder, gitEnv(), openTimeoutMs)).split(
        '\n',
      )
      objects = objectsLine
      top = topLine
    } catch (error) {
      if (error instanceof GitTimeout) throw error
      return { problem: errorCode(error) === 'ENOENT' ? 'no-git' : 'not-a-repo' }
    }
    if (!keep) rmSync(storeDir, { recursive: true, force: true })
    mkdirSync(join(storeDir, 'objects'), { recursive: true })
    let index = join(storeDir, 'index')
    if (keep) {
      // Each run gets its own index: a git an earlier run left running may write its index late, over objects
      // the store has since dropped.
      for (const name of readdirSync(storeDir)) {
        if (name.startsWith('index')) rmSync(join(storeDir, name), { force: true })
      }
      index = join(storeDir, `index-${process.pid}-${randomBytes(4).toString('hex')}`)
    }
    const env = gitEnv({
      GIT_INDEX_FILE: index,
      GIT_OBJECT_DIRECTORY: join(storeDir, 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objects,
    })
    const store = new SnapshotStore(folder, git, env, timeoutMs, top, storeDir)
    // A pull while Blueprint was closed then counts at the first snapshot.
    if (keep) store.last = readLast(storeDir)
    return store
  }

  get busy(): boolean {
    return this.running > 0
  }

  idle(): Promise<void> {
    return this.chain.then(() => undefined)
  }

  snapshot(): Promise<string> {
    return this.take().then((s) => s.tree)
  }

  /** A snapshot, with its place in the order: carry() moves an older tree past what Git wrote since. */
  take(): Promise<Snapshot> {
    this.running++
    const result = this.chain.then(async () => {
      let tree = ''
      let head: string | undefined
      for (let tries = 0; tries < HEAD_TRIES; tries++) {
        head = await this.head()
        await this.exec(['add', '-A', '--', '.', NOT_LFS])
        await this.syncLfs()
        tree = (await this.exec(['write-tree'])).trim()
        const after = await this.head()
        if (after === head) break
        // HEAD moved while Git read the Folder: the tree may hold both sides of it.
        head = undefined
      }
      const seq = ++this.seq
      const before = this.last
      await this.noteMove(before, { tree, head }, seq)
      this.last = { tree, head }
      if (before?.tree !== tree || before.head !== head) writeLast(this.storeDir, this.last)
      return { tree, seq }
    })
    // After the tree is known, so no reply waits for it, but before the next snapshot starts.
    const kept = result.then(({ tree }) =>
      this.keepBlobs(tree).catch((error: unknown) => {
        console.warn('Review could not copy the content only the repository keeps:', error)
      }),
    )
    this.chain = kept.then(
      () => undefined,
      () => undefined,
    )
    return result.finally(() => {
      this.running--
    })
  }

  private async head(): Promise<string | undefined> {
    try {
      return (await this.exec(['rev-parse', '--verify', '-q', 'HEAD^{commit}'])).trim() || undefined
    } catch {
      // No commit yet.
      return undefined
    }
  }

  private async noteMove(
    before: { tree: string; head?: string } | undefined,
    after: { tree: string; head?: string },
    seq: number,
  ): Promise<void> {
    if (!before?.head || !after.head || before.head === after.head || before.tree === after.tree) return
    try {
      const reflog = await this.exec(['log', '-g', '--format=%H%x09%gs', `-n${REFLOG_STEPS}`, 'HEAD']).catch(
        () => '',
      )
      const span = writingSpan(reflog, before.head, after.head)
      if (!span) return
      const listing = ['diff-tree', '-r', '-z', '--no-renames', '--no-abbrev']
      const [snapshots, heads] = await Promise.all([
        this.exec([...listing, before.tree, after.tree]),
        this.exec([...listing, span.from, span.to]),
      ])
      const paths = movedPaths(parseTreeDiff(snapshots), parseTreeDiff(heads))
      if (paths.length > 0) this.moves.push({ seq, paths })
    } catch (error) {
      // Then what Git wrote shows as changed outside Claude, as before.
      console.warn('Review could not read what Git wrote as HEAD moved:', error)
    }
  }

  /**
   * Moves `tree`, a snapshot taken at `seq`, past each file Git wrote since as HEAD moved, where the tree still
   * held what Git replaced. A file changed since keeps its content, so that change still lists.
   */
  async carry(tree: string, seq: number): Promise<Snapshot> {
    const moves = this.moves.filter((m) => m.seq > seq)
    const last = moves.at(-1)
    if (!last) return { tree, seq }
    const current = new Map<string, IndexEntry>()
    const raw = await this.exec(['ls-tree', '-r', '-z', '--full-tree', tree])
    for (const record of raw.split('\0')) {
      const tab = record.indexOf('\t')
      const [mode, , blob] = record.slice(0, tab).split(' ')
      if (tab >= 0 && mode && blob) current.set(record.slice(tab + 1), { mode, blob })
    }
    const lines = new Map<string, string>()
    for (const { paths } of moves) {
      for (const { path, from, to } of paths) {
        const had = current.get(path)
        if (!sameEntry(had, from)) continue
        if (to) current.set(path, to)
        else current.delete(path)
        // Mode 0 with a null id removes the entry.
        lines.set(
          path,
          to ? `${to.mode} ${to.blob}\t${path}` : `0 ${'0'.repeat(had?.blob.length ?? 40)}\t${path}`,
        )
      }
    }
    if (lines.size === 0) return { tree, seq: last.seq }
    const index = join(this.storeDir, `index-carry-${randomBytes(4).toString('hex')}`)
    const env = { ...this.env, GIT_INDEX_FILE: index }
    try {
      await this.exec(['read-tree', tree], env)
      await this.exec(['update-index', '--index-info'], env, `${[...lines.values()].join('\n')}\n`)
      const carried = (await this.exec(['write-tree'], env)).trim()
      // Its blobs came from HEAD, which may move on and leave them to a gc.
      await this.keepBlobs(carried).catch((error: unknown) => {
        console.warn('Review could not copy the content only the repository keeps:', error)
      })
      return { tree: carried, seq: last.seq }
    } finally {
      rmSync(index, { force: true })
    }
  }

  async has(tree: string): Promise<boolean> {
    try {
      await this.exec(['cat-file', '-e', `${tree}^{tree}`])
      return true
    } catch {
      return false
    }
  }

  async changes(base: string, now: string): Promise<GitChange[]> {
    const [raw, numstat] = await Promise.all([
      this.exec(['diff', '--no-renames', '--relative', '-z', '--raw', '--no-abbrev', base, now]),
      this.exec(['diff', '--no-renames', '--relative', '-z', '--numstat', base, now]),
    ])
    return parseChanges(raw, numstat)
  }

  /** `--literal-pathspecs` makes a path like `app/[id]/page.tsx` name that file only, not a glob. */
  diff(base: string, now: string, path: string): Promise<string> {
    return this.exec([
      '--literal-pathspecs',
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--relative',
      base,
      now,
      '--',
      path,
    ])
  }

  private async syncLfs(): Promise<void> {
    const repo = this.repoEnv
    const [trackedRaw, untrackedRaw, storedRaw] = await Promise.all([
      this.exec(['ls-files', '-s', '-z', '--full-name', '--', LFS], repo),
      this.exec(['ls-files', '-z', '--full-name', '--others', '--exclude-standard', '--', LFS], repo),
      this.exec(['ls-files', '-s', '-z', '--full-name', '--', LFS]),
    ])
    const tracked = parseStaged(trackedRaw)
    const untracked = untrackedRaw.split('\0').filter(Boolean)
    const stored = parseStaged(storedRaw)
    if (tracked.size === 0 && untracked.length === 0 && stored.size === 0) return
    // With the filter off, a file whose stat changed is compared as it is, with its pointer: a change.
    const dirty = new Set(
      tracked.size === 0
        ? []
        : (
            await this.exec(
              ['--no-optional-locks', ...NO_LFS_FILTER, 'diff-files', '-z', '--name-only', '--', LFS],
              repo,
            )
          )
            .split('\0')
            .filter(Boolean),
    )
    const wanted = new Map<string, IndexEntry>()
    for (const [path, entry] of tracked) if (!dirty.has(path)) wanted.set(path, entry)
    for (const path of [...dirty, ...untracked]) {
      const entry = await this.lfsEntry(path)
      if (entry) wanted.set(path, entry)
    }
    for (const path of this.lfsPointers.keys()) if (!wanted.has(path)) this.lfsPointers.delete(path)
    const lines: string[] = []
    for (const [path, entry] of wanted) {
      const had = stored.get(path)
      if (had?.mode !== entry.mode || had.blob !== entry.blob)
        lines.push(`${entry.mode} ${entry.blob}\t${path}`)
    }
    // Mode 0 with a null id removes the entry.
    for (const [path, had] of stored)
      if (!wanted.has(path)) lines.push(`0 ${'0'.repeat(had.blob.length)}\t${path}`)
    if (lines.length > 0) await this.exec(['update-index', '--index-info'], this.env, `${lines.join('\n')}\n`)
  }

  private async lfsEntry(path: string): Promise<IndexEntry | undefined> {
    const file = join(this.top, path)
    let stat: Stats
    try {
      stat = await lstat(file)
    } catch {
      return undefined
    }
    if (!stat.isFile()) return undefined
    const mode = stat.mode & 0o111 ? '100755' : '100644'
    const known = this.lfsPointers.get(path)
    if (known?.size === stat.size && known.mtimeMs === stat.mtimeMs && known.ino === stat.ino) {
      return { mode, blob: known.blob }
    }
    const pointer = lfsPointer(await sha256Of(file), stat.size)
    const blob = (await this.exec(['hash-object', '-w', '--stdin'], this.env, pointer)).trim()
    this.lfsPointers.set(path, { size: stat.size, mtimeMs: stat.mtimeMs, ino: stat.ino, blob })
    return { mode, blob }
  }

  /** Copies blobs of `tree` only the repository has and HEAD lacks: a gc there may prune them. */
  private async keepBlobs(tree: string): Promise<void> {
    const listing = ['diff-tree', '-r', '-z', '--no-renames', '--no-abbrev', '--diff-filter=AMT']
    const raw = await this.exec([...listing, 'HEAD', tree]).catch(async () =>
      // No commit yet: compared with the empty tree.
      this.exec([...listing, (await this.exec(['hash-object', '-t', 'tree', '/dev/null'])).trim(), tree]),
    )
    const objects = this.env['GIT_OBJECT_DIRECTORY'] ?? ''
    const missing = new Set<string>()
    const tokens = raw.split('\0')
    for (let i = 0; i + 1 < tokens.length; i += 2) {
      // A submodule's entry (mode 160000) is a commit, not a blob.
      const [, newMode, , blob] = tokens[i].split(' ')
      if (!blob || newMode === '160000' || this.copied.has(blob)) continue
      if (!existsSync(join(objects, blob.slice(0, 2), blob.slice(2)))) missing.add(blob)
    }
    if (missing.size === 0) return
    mkdirSync(join(objects, 'pack'), { recursive: true })
    await this.exec(
      ['pack-objects', '-q', join(objects, 'pack', 'pack')],
      this.env,
      `${[...missing].join('\n')}\n`,
    )
    for (const blob of missing) this.copied.add(blob)
  }

  private exec(args: string[], env = this.env, input?: string): Promise<string> {
    return run(this.git, args, this.folder, env, this.timeoutMs, input)
  }
}

const LAST = 'last-snapshot.json'
const OBJECT_ID = /^[0-9a-f]{40,64}$/

/** The store's latest tree and the HEAD it was taken at, for the next run. */
function writeLast(storeDir: string, last: { tree: string; head?: string }): void {
  try {
    const file = join(storeDir, LAST)
    const temp = `${file}.${process.pid}`
    writeFileSync(temp, JSON.stringify(last))
    renameSync(temp, file)
  } catch (error) {
    console.warn('Review could not keep its latest snapshot for the next run:', error)
  }
}

function readLast(storeDir: string): { tree: string; head: string } | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(storeDir, LAST), 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || !('tree' in parsed) || !('head' in parsed))
      return undefined
    const { tree, head } = parsed
    if (typeof tree !== 'string' || typeof head !== 'string') return undefined
    return OBJECT_ID.test(tree) && OBJECT_ID.test(head) ? { tree, head } : undefined
  } catch {
    return undefined
  }
}

function isGone(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return false
  } catch (error) {
    return errorCode(error) === 'ESRCH'
  }
}

export function createReviewDir(base: string): { dir: string; remove(): void } {
  mkdirSync(base, { recursive: true })
  for (const name of readdirSync(base)) {
    const match = /^review-(\d+)-/.exec(name)
    if (match && isGone(Number(match[1]))) rmSync(join(base, name), { recursive: true, force: true })
  }
  const dir = mkdtempSync(join(base, `review-${process.pid}-`))
  chmodSync(dir, 0o700)
  const remove = (): void => {
    // A snapshot's git may still run at quit, and each temp file it makes recreates the folders that lead to
    // it. Each try removes what it made since the last one. A dir left after the last try goes at the next start.
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 20 })
    } catch (error) {
      console.warn('Review could not remove its folder; the next start clears it:', error)
    }
  }
  return { dir, remove }
}
