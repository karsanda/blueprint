---
type: Note
title: Review
description: How Blueprint records the Folder's state, computes Changes and tells who made them
---

Code-level detail for [Review what Claude changed](../../usecase/blueprint/review_what_claude_changed.md) and [Act on a changed file](../../usecase/blueprint/act_on_a_changed_file.md). Snapshots and diffs were proven in the feasibility prototype. The timing and attribution rules were checked against Claude Code 2.1.330 on 2026-11-21 (see [Claude sessions](../claude_sessions/notes.md)).

## Snapshots

A snapshot is the whole Folder as a git tree. Blueprint makes it with its own index file and its own object store, so the Developer's staging area, files and repository are never written:

```sh
export GIT_INDEX_FILE=<store>/index
export GIT_OBJECT_DIRECTORY=<store>/objects
export GIT_ALTERNATE_OBJECT_DIRECTORIES=<the repository's objects dir>
git add -A -- . ':(exclude,attr:filter=lfs)'
git write-tree
```

- `<store>` is one folder per Folder. For the Blueprint that holds the Folder (see [Claude sessions](../claude_sessions/notes.md), One Blueprint per Folder) it is `<user data>/review-kept/<folderKey>`, kept across runs so This session survives a reopen (see Kept sessions below). Any other Blueprint uses a folder that belongs to its run: `<user data>/review-<pid>-<random>`. Blueprint removes that one on quit, and on start removes any left by a run whose process is gone. So two Blueprints on one Folder never share a store.
- An index never outlives its objects: an index whose objects are gone breaks `write-tree`. The kept store keeps its objects, but each run gets a fresh index of its own, `index-<pid>-<random>`, and removes those of earlier runs. A git an earlier run left running can finish after the next run has wiped the store; with one shared index it wrote back entries whose objects were gone, and every snapshot failed with `invalid object`. An earlier index may also name objects the repository has collected since.
- The repository's objects dir is `git rev-parse --path-format=absolute --git-path objects`, which also works in a linked worktree.
- `-- .` keeps the snapshot to the Folder when the Folder is a subfolder of a repository.
- `.gitignore` is respected, and untracked files are included.
- Every git command that reads a snapshot (`write-tree`, `diff`) runs with the same environment.
- After `write-tree`, a snapshot copies into the store the blobs of its tree that the store reads only from the repository, unless HEAD names them. The repository may hold such a blob as unreachable, and a `git gc` would prune it (see the `git gc` check below). `git diff-tree` against HEAD (the empty tree before the first commit) lists the candidates. Those `git add` wrote into the store are loose objects there, so a look for the file finds them, and blobs copied once are remembered. `git pack-objects` writes the rest into a pack in the store. A blob HEAD names stays reachable through HEAD and its reflog. The copy runs once the tree is known, so no reply waits for it, and before the next snapshot. A copy that fails is logged and leaves the snapshot as it was. Usually that is one more git command per snapshot.
- Every git command, `rev-parse` included, also gets config through `GIT_CONFIG_COUNT`: `core.fsmonitor=false`, `core.splitIndex=false`, `core.hooksPath=/dev/null`, `gc.auto=0` and `core.safecrlf=false`. Checked on git 2.56.1: without the first four, the repository's config made a snapshot start an fsmonitor daemon that kept running, write `fsmonitor--daemon*` and `sharedindex.*` into `.git`, and run a `post-index-change` hook. Without the last, `core.autocrlf=input` with `core.safecrlf=true` made every snapshot fail on a file with mixed line endings. `core.safecrlf` only checks; it never writes.
- The repository's attributes apply, from `.gitattributes`, `.git/info/attributes` or a global attributes file. Eol rules and clean filters run as in the Developer's own `git add`.
- Files stored with Git LFS are left out of the `git add` by the `:(exclude,attr:filter=lfs)` pathspec. Git LFS's filter writes each file it cleans into `.git/lfs/objects`, and a raw LFS file goes into the store whole, on every launch. Checked on git 2.56.1: with the empty tree as `GIT_ATTR_SOURCE`, a 2 MB LFS file put 2 MB into the store. An empty `filter.lfs.process` does too: git then runs no `filter.lfs.clean` either, since a process filter takes precedence.
- Instead, after the `git add` each snapshot puts every LFS file under the Folder into the store's index as the pointer git-lfs writes: `version https://git-lfs.github.com/spec/v1`, `oid sha256:<hex>` and `size <bytes>` ([#22](https://github.com/karsanda/blueprint/issues/22)). `git ls-files` on the repository's own index lists the tracked and the untracked LFS files, `:(attr:filter=lfs)` keeping to the Folder. A tracked file that `git diff-files` finds unchanged by its stat keeps the repository's pointer blob, so a checkout costs nothing. Any other file is read once to hash it, for each size, time and inode it has, and only its pointer goes into the store, through `git hash-object -w --stdin`. `git update-index --index-info` writes the entries that changed, and removes those of files that are gone. Every command that may read an LFS file runs with `filter.lfs.process`, `filter.lfs.clean` and `filter.lfs.smudge` empty and `filter.lfs.required=false`, so git-lfs never runs. Its Changes show as binary: `diff.lfs.binary=true` is part of every command's config, for files marked `diff=lfs`. An LFS file without `diff=lfs` shows its pointer's lines instead.
- The one-file diff runs as `git --literal-pathspecs diff`, so a path like `app/[id]/page.tsx` names that file only, not a glob. The add cannot read pathspecs literally: its exclude needs pathspec magic.
- Snapshots of one Folder run one at a time. Two `git add` runs on one index file collide on its lock.
- Without Git, or outside a repository, Blueprint takes no snapshots and holds no replies. A repository with no commits works: `git init` already made its objects dir.
- Checked: after a change, a snapshot added 6 objects to the store and none to the repository, and `git status` was unchanged.
- Measured: 3 ms on Blueprint's own Folder. On 50,000 files, about 250 ms for the first snapshot and 25 ms after. Copying the repository's `.git/index` in as the starting index brings the first down to about 30 ms. Blueprint does not: a split index or an fsmonitor extension makes that copy unsafe.
- Opening a Folder waits only for `rev-parse`. The first snapshot runs in the background, so the window does not wait for it.

### Slow and failing Git

- Claude's start waits for the session base, and the reply to `UserPromptSubmit` and `PreToolUse` waits for its snapshot. Each wait races one 8-second timer that covers the queue too. A wait never exceeds 8 seconds, under the 10-second timeout of those hooks.
- A session or turn base whose wait ran out is late: Claude Code went on before Git read the Folder, so Claude's first changes may be in the base and missing from the list. Its Changes say `Git read this Folder slowly, so Claude's first changes in this turn may be missing.` (or `in this session`) above the list ([#23](https://github.com/karsanda/blueprint/issues/23)). A session base whose wait ran out while the store still opened is late too. A kept base, a failed one and a snapshot before a command never are.
- Git goes on after the wait ends. A git command is stopped only after 5 minutes, which frees the snapshots queued behind a hung git. Stopping it sooner saves no work: the next `git add` would start cold again. A snapshot that fails frees the next one.
- `rev-parse` is stopped after 8 seconds: it reads no working files, and the window waits for it. One that gives no answer says nothing about the Folder. The Changes pane says Git could not read it, and each refresh tries to open the store again until it opens.
- A snapshot that lands after its wait ended still counts:
  - The session is registered when Claude starts, with its base pending, so its hooks count while the base is read.
  - A late turn base still becomes the turn base for its prompt, unless a newer Developer prompt arrived since. The turn itself starts when the prompt arrives, so what Claude touches while the base is read belongs to it.
  - A late snapshot before a command still pairs with the snapshot after it. When it reads the Folder after the command has written, that command's files count as outside Claude.
  - A late base may include Claude's first edits. Those then do not show.
  - Snapshots run in order, so each one that succeeds becomes the latest tree, whichever moment took it. A list never compares a base with an older tree.
- While the shown range's base is read, the Changes pane says `Review is reading this Folder with Git.`
- When a snapshot or the list fails, for example on a git stopped at 5 minutes or a deleted Folder, the Changes pane says `Review could not read this Folder with Git. It tries again shortly.` The next refresh that succeeds replaces it. A base whose snapshot failed shows that message too. The next snapshot that succeeds, from a refresh or a hook, becomes that base.

### When Blueprint takes one

| Moment | Snapshot | Used for |
| --- | --- | --- |
| Blueprint starts Claude, before the process runs | session base | This session |
| `UserPromptSubmit` from the Developer, before replying | turn base | This turn |
| `PreToolUse` for `Bash` or an MCP tool, before replying | before the command | who made a Change |
| `PostToolUse` or `PostToolUseFailure` for `Bash` or an MCP tool | after the command | who made a Change, refresh |
| Any other `PostToolUse`, `Stop`, any Blueprint window coming to the front, and every 2 seconds while the Changes pane is visible | now | refresh |

- The status signal goes out when the hook arrives. Only the reply waits for the snapshot.
- Claude Code waits for the reply to `UserPromptSubmit` and `PreToolUse` hooks, up to the hook's timeout. Holding the reply until the snapshot is written puts the base before Claude's first edit. These two hooks get a 10-second timeout, and Blueprint holds the reply at most 8 seconds. Past their timeout, Claude Code goes on silently.
- Claude Code also fires `UserPromptSubmit` for its own messages: `<task-notification>` when a background command ends, and `<agent-message from="…">` when a subagent hands back. A prompt that begins with either does not start a turn: This turn stays on the Developer's last prompt. It still marks the session Working. The format is not documented: Blueprint relies only on these two openings.
- A refresh that finds a snapshot already running waits for it, then refreshes once, however many refreshes asked meanwhile. The running snapshot may have read the Folder before the latest change ([#63](https://github.com/karsanda/blueprint/issues/63)). While the shown range's base is read, a refresh says so at once instead.
- A refresh also waits for the refresh before it to send its list. Each refresh that takes a snapshot drops the list an earlier one still builds. On a Folder Git reads slower than refreshes come, such as the 2-second poll, the pane would never show a list. Under a test git 40 ms slower per call, 29 review unit tests failed that way. A change of view, Folder or session still drops the older list at once.
- Review state belongs to one Claude start of a tab, keyed by its start key like the hooks: the session base, the turn base and the touched paths. Restarting the tab replaces it. `/clear` keeps it, although Claude Code's `session_id` changes.

### Kept sessions

This session survives a reopen ([#27](https://github.com/karsanda/blueprint/issues/27)), for the Blueprint that holds the Folder.

- Each conversation gets a record `<kept store>/sessions/<session id>.json`: the session base's tree and every path the session touched since its start. The id must be a session id (a UUID), so it never names another file.
- The record is written when the base lands, at each touch, and at a prompt that names a new session id. It follows the conversation the tab saves: after `/clear` it moves to the new id at the next prompt, as the tab's saved conversation does.
- A tab that resumes a conversation gets its record back: the old base, and its touched paths credited to the tab again. This turn starts over: it says there is no prompt yet. A record whose base tree is gone from the store is ignored, and a new base is taken.
- Closing a tab drops its record, and so does a start that does not continue the tab's conversation, such as Restart. Records untouched for 30 days are dropped when the Folder opens. When none is left, the whole kept store goes, so it starts afresh instead of growing. What cannot go stays for a later run, such as objects a git of an earlier run still writes there: no kept session needs them. An earlier wipe that failed this way stopped the store from opening, and the review said the Folder was not a Git repository.
- Known gap: while a conversation stays open for weeks, the kept store keeps every snapshot's new objects.

### Why not a file watcher

Node's recursive `fs.watch` adds an inotify watch for every directory, ignored ones like `node_modules` included, and this machine's limit is 65,536. A watcher would also need its own ignore rules. Snapshots let Git apply `.gitignore` and cost milliseconds. The price: an edit outside Claude shows within 2 seconds, not at once.

## Computing Changes

- The list is `git diff --raw --no-abbrev --no-renames <base> <now>`, with `--numstat` for the counts. A count of `-` means a binary file.
- Each Change carries a content id from `--raw`: the new blob, or the old one for a deleted file. A file that changes again with the same counts still sends a new list, so the difference follows it.
- The difference for one file is `git diff --no-color --no-renames <base> <now> -- <path>`. A new or deleted file shows whole.
- This turn compares with the turn base. Before the first prompt there is no turn base, and the Changes pane says so.
- This session compares with the session base.

### When Git brings in commits

A pull, a rebase or a checkout writes files into the Folder that nobody in the session changed ([#120](https://github.com/karsanda/blueprint/issues/120)). Without care they would list as changed outside Claude.

- Each snapshot also records HEAD, read before `git add` and after `write-tree`. When the two differ, HEAD moved while Git read the Folder, and the snapshot is taken again, up to three times. After that, its HEAD counts as unknown.
- When HEAD differs between two snapshots, Git may have written files. HEAD's reflog says which steps moved it. Commit steps (`commit:`, `commit (initial):`, `commit (amend):`) write no file, so those at either end of the move are left out. A move of only commits writes nothing. A merge's commit is not such a step. When the reflog does not reach the older HEAD, the whole move counts.
- A path counts as written by Git when the snapshots changed it exactly as HEAD did over the remaining span: `git diff-tree` of the two snapshots and of the two HEADs give the same old and new entry. A file changed but not committed matches neither HEAD, so it never counts.
- The store keeps each such move under the sequence number of the snapshot after it. Each base knows the sequence number of its own snapshot. Before a list or a difference, the base is carried past every later move: a path whose base entry is still the move's old entry takes the new one. A path someone changed keeps its entry, so its change still lists, with the pull's lines in it too. The carried base replaces the base, so This session's kept record survives a reopen with it.
- Both bases of the shown session are carried before each list, so This session stays right when the Developer views only This turn across a pull.
- The snapshots before and after a Claude command are compared through the same carry. A pull Claude runs then touches none of the files it brought in, and adds no overlap.
- A kept store saves its latest tree and HEAD in `last-snapshot.json`. A pull while Blueprint is closed then counts at the first snapshot of the next run. A kept base counts as taken before every snapshot of the run.
- Carried trees take their blobs from HEAD. The store copies those only HEAD's history holds, as it does for snapshots.
- A file changed and committed between the pull's steps, before the next snapshot, counts as written by Git. Steps of other kinds than a commit may sit around it.

## Who made a Change

A Change is made by every Claude session that touched its path in the chosen range: this turn, or this session, of the session the Changes pane shows. A Change no session touched is changed outside Claude.

Claude touched a path when:

- a `PostToolUse` for `Write`, `Edit` or `NotebookEdit` named it (`tool_input.file_path`, or `tool_input.notebook_path`). The path is absolute; Blueprint makes it relative to the Folder. Claude Code runs in the Folder's real path, so for a Folder opened through a symlink the path is under the real path. Blueprint matches it against the Folder as given and its real path, and by the file's own real path when the file exists.
- it differs between the snapshots before and after one of Claude's `Bash` commands, or one of its calls to another program's tool, which Claude Code names `mcp__<server>__<tool>` ([#21](https://github.com/karsanda/blueprint/issues/21)). The two hooks share a `tool_use_id`, and the after snapshot comes from `PostToolUse` or, when the command fails, `PostToolUseFailure`. Both hooks match `Bash|mcp__.*`.

A subagent's tool hooks reach the same start key, so its edits count as the session's.

Claude Code can run a subagent in the background. The turn then ends at once. The subagent's edits, and its permission prompts, arrive during a later turn. There they count as Claude's.

Blueprint keeps one touch log for the Folder: each touch records the path, the session's tab and a sequence number. A range starts at the sequence number reached when its base was taken: the shown session's latest Developer prompt for This turn, its start for This session. So a path Claude touched before the range and the Developer changed since counts as outside Claude. A closed session's touches stay in the log, under its last name.

Two sessions overlap when both touched the same path since each of them started. Both tabs then show an overlap mark that names the other session and lists the paths. The mark goes when one of the two closes or restarts, or when the Developer clears it from the mark's menu on either tab ([#24](https://github.com/karsanda/blueprint/issues/24)). Clearing records the touch log's sequence number for each pair the tab overlaps with. From then on that pair counts only paths one of them touched after it, so the mark shows again once either touches a path both touched. Clearing lasts for the run: a reopen that resumes kept sessions computes their overlaps afresh.

Known gaps, also listed in the use case:

- `Bash` with `run_in_background` fires `PostToolUse` when the command starts. Its later changes count as outside Claude.
- A Developer edit made while a Claude `Bash` command or MCP tool runs counts as Claude's. So does one made while its permission prompt waits: the prompt falls between `PreToolUse` and `PostToolUse`. Blueprint cannot tell which program wrote a file without the Operating system's tracing rights ([#19](https://github.com/karsanda/blueprint/issues/19)).
- A file that both Claude and the Developer changed counts as Claude's.
- While one session runs a `Bash` command or MCP tool, another session's edits in that time count as the first session's too.

One more gap, too fine for the use case:

- The snapshot after a `Bash` command runs in the background. When the next prompt arrives first, the command's touches can land in the next turn.

## The Changes pane

The list of Changes and the difference of the picked one share one pane, Changes ([#35](https://github.com/karsanda/blueprint/issues/35)). Up to v0.1.2 they were two panes, Changes and Difference.

- List: it shows the Claude session focused last. Its header names that session and switches between This turn and This session. The header sits at the top of the list, in either arrangement. Each row shows ● with the names of the sessions that made it, or ○ for changed outside Claude, then the path, and the added and removed line counts.
- Difference: picking a row shows that Change's difference in the same pane. No other tab or pane becomes active. The difference follows each refresh, and empties when the Change leaves the list. Before a pick it says `Pick a change to see its difference.`
- When the Folder is not under Git, or Git is not installed, the list explains that review needs Git.
- Arrangement: the pane follows its dockview panel's width, not a size measured inside it, so a scrollbar cannot flip it. At 800 px or wider, the list sits on the left and the difference on the right. Narrower, the list sits on top and the difference below. dockview sets the pane's width, never its content, so the arrangement cannot flap. A pane with no size keeps the arrangement it had. dockview hides a pane behind a zoomed one by giving it no size along its parent's axis: no width in a row, no height in a column. 800 px is a design call: about 240 px of list beside an 80-column difference with its line numbers. In the default layout the pane is narrower, so it opens with the list on top.
- Divider: shadcn/ui's Resizable, on `react-resizable-panels`. Two panels with a handle between them, side by side or stacked as the arrangement says. The handle is named `Resize the list`. It takes the keyboard, and the arrow keys resize, as the library provides; with the keyboard on it, its hit area shows as a band. The two panels' ids, which become DOM ids, are `changes-list` and `changes-difference`. Neither side gets below 15% of the pane (a design call). The library listens on the page it mounted in, so the divider is rebuilt each time the pane lands in another window's page. dockview keeps a hidden tab out of any page until it shows, so the page is checked when the pane shows or moves. A rebuilt part takes back its scroll position: the list takes back the Change that was at its top, since in a narrower list rows wrap and the same offset would show other Changes. The difference shows the last difference and its highlighting at once, kept for that, instead of the empty note and plain rows until they come again.
- Sizes: the list's share in percent, one for each arrangement, so a change of arrangement brings back that arrangement's own size. Defaults: 30 beside, 35 above (a design call). They live in the panel's params, so `toJSON` saves them and `fromJSON` brings them back. `updateParameters` fires dockview's layout change (reason `panelParameters`), so the usual 500 ms layout save picks them up. The pane writes them when a drag or a key ends, not on every frame.
- Why Resizable: the other way considered was a divider of our own. It needs no library, but its drag, keys and accessibility labels would all be ours. Resizable gives both directions, the keys and an accessible separator, and moves toward more shadcn/ui components ([#33](https://github.com/karsanda/blueprint/issues/33)). Its cost is one dependency.
- The 2-second refresh runs while the pane is shown and its window is in view, as before.
- Main owns the snapshots and the git calls. How the list and the difference reach the renderer is left to the build.

## Act on a changed file

A menu on each row of the list ([#126](https://github.com/karsanda/blueprint/issues/126)): Base UI's `ContextMenu` on a right-click, and a `Menu` behind a `…` button that shows on the row's hover or focus. Both hold the same items, which open in the pane's own window, so they work in a pop-out.

- Open calls `openChange`, which runs `shell.openPath`: the desktop's app for the file, as a double-click in the file manager would. When the desktop answers with a problem, such as no app for the file, the list shows it in a note. Show in folder calls `showChange`, which runs `shell.showItemInFolder`. Copy path writes the path from the Folder's root, as the list shows it, through the clipboard call the terminals use.
- Main opens or shows only a file the page was last sent as a Change, and only inside the Folder (`ReviewService.fileOf`). So a page cannot have the desktop open any file it names, including a path with `..`. A deleted file has nothing to open or show; its menu offers Copy path only.
- Opening runs the desktop's choice for the file. For a script or a launcher, that choice is the desktop's: Blueprint adds no check of its own, as a file manager adds none.
- The e2e tests replace `shell.openPath` and `shell.showItemInFolder` in main, so no app or file manager opens on the desktop running them.

## Drawing the difference

- Blueprint's own renderer, not Monaco. It parses the unified diff into rows and change blocks, highlights with Shiki and draws a revision cloud around each change block.
- Shiki loads a small fixed set of languages when first needed. Other files show plain.
- Revision clouds mark the Changes any Claude session made. A Change outside Claude shows plain.
- Long lines wrap in the text column, as on GitHub and GitLab, and the difference never scrolls sideways. The line numbers and the sign keep their columns, so a wrapped line's continuation starts under its text. A line with no spaces breaks anywhere. Changed on 2026-12-12 at the Developer's ask: until then rows kept their full width, and a long line scrolled the whole difference sideways.
- The revision cloud is a scalloped SVG path sized to the block (`cloudPath` in `~/Workspace/blueprint-prototype/src/looks/looks.js`).

## Checked in the real app

Checked on 2026-11-21 with the built app and Claude Code 2.1.330, in manual mode, on a scratch Git repository:

- `Write` and `Bash` Changes showed as Claude's in This turn. A failing `Bash` command did too.
- Each permission prompt stayed open until answered, so Blueprint's `PreToolUse` hook did not answer it. Folder hooks ran beside Blueprint's.
- An edit from the Shell pane showed as outside Claude within 1 second.
- A background command left This turn unchanged. Its late file showed as outside Claude, the known gap.
- This session kept every earlier Change, also after `/clear`.
- The difference showed one revision cloud on Claude's Change, and none on a Change outside Claude.
- The repository's object count and `git status` were untouched, apart from the changed files.

## Open checks

None left. The two below were checked on 2026-11-22 against the review service and real git ([#28](https://github.com/karsanda/blueprint/issues/28)).

- **`git gc`.** The store's trees can name objects that live only in the repository. In the check, a file's content had been staged, then unstaged, so the repository held it as a dangling blob. A snapshot named that blob without writing it into the store. `git gc --prune=now` removed it. From then on every refresh failed with `unable to read <blob>`. Changes said Git could not read the Folder, and that range never recovered. Snapshots now copy such blobs into the store (see Snapshots above, [#52](https://github.com/karsanda/blueprint/issues/52)), and a unit test repeats this check.
- **Clean filters run less often than every snapshot.** A filter in any attributes file (`.gitattributes`, `.git/info/attributes` or a global one) ran for every file in a run's first snapshots, since each run starts a fresh index. It also ran for files changed within the same second as a snapshot, which git cannot trust by their time stamps. After that, it ran only for files that changed. With five files: 30 runs by the session's start, 5 more over three refreshes, then 2 for the one file edited. So a filter that writes into the repository writes once per file per run, then per changed file. Git LFS's is the only such filter known, and it never runs: Blueprint writes its files' pointers itself (see Snapshots).
