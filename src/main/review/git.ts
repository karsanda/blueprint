import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  type Stats,
} from 'node:fs'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Change } from '../../shared/api'

export type GitChange = Omit<Change, 'by'>
export type GitProblem = 'no-git' | 'not-a-repo'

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

  private constructor(
    private readonly folder: string,
    private readonly git: string,
    private readonly env: NodeJS.ProcessEnv,
    private readonly timeoutMs: number,
    private readonly top: string,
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
    return new SnapshotStore(folder, git, env, timeoutMs, top)
  }

  get busy(): boolean {
    return this.running > 0
  }

  idle(): Promise<void> {
    return this.chain.then(() => undefined)
  }

  snapshot(): Promise<string> {
    this.running++
    const result = this.chain.then(async () => {
      await this.exec(['add', '-A', '--', '.', NOT_LFS])
      await this.syncLfs()
      return (await this.exec(['write-tree'])).trim()
    })
    // After the tree is known, so no reply waits for it, but before the next snapshot starts.
    const kept = result.then((tree) =>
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
