---
type: Note
title: Claude sessions
description: How Blueprint runs Claude Code and learns each session's status
---

Code-level detail for [Talk to Claude in a pane](../../usecase/blueprint/talk_to_claude_in_a_pane.md), [Know when Claude needs me](../../usecase/blueprint/know_when_claude_needs_me.md) and [Run several Claude sessions](../../usecase/blueprint/run_several_claude_sessions.md). Proven in the feasibility prototype (`~/Workspace/blueprint-prototype`, see its `VERDICT.md`).

## Running Claude Code

- Each Claude session is the real `claude` CLI in a pseudo-terminal (node-pty), drawn with xterm.js and its WebGL renderer, with the ligatures add-on loaded before WebGL.
- Wheel scrolling (#118): xterm moves 50 pixels a wheel step whatever the step asks, so a Linux wheel or touchpad step of 120 moved it less than half as far as a page. `TerminalSession` listens for `wheel` in the capture phase on the terminal's element and scrolls `deltaY` pixels in whole rows (`terminal/wheel.ts`), carrying the part of a row to the next step. xterm skips a step whose default is prevented. It leaves the step to xterm when a program takes the mouse, on the alternate screen, and with Shift, Ctrl or Alt. This holds for shells too. A program that takes the mouse gets the report as user input, and xterm scrolls to the bottom on user input, so scrolling there too would only flicker.
- Blueprint passes `--session-id <uuid>` for a new conversation (and `--resume <sessionId>` instead for a resumed one) so every hook event names its session, and `--settings <file>` to add its hooks. The file is one per Claude start, and the hook URL in it ends in a per-start key. That key, not `session_id`, routes hooks to the tab.
- The environment drops the markers a running Claude Code session gives its children (`CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_SESSION_ID` and more; the list is `NESTING` in `src/main/terminal/spec.ts`). So a Blueprint started from inside a Claude Code session still runs normal sessions. Claude Code's own settings, such as `CLAUDE_CODE_USE_BEDROCK`, pass through. Newer Claude Code versions add markers: a session footer saying "inherited … marker" means one is missing from the list.
- Blueprint looks for `claude` on PATH, then in `~/.local/bin` and `~/.claude/local`, because a desktop launcher often starts apps without `~/.local/bin` on PATH. On macOS, Blueprint first takes the login shell's environment, because an app opened from Finder starts with a short one (see [Release](../release/notes.md)).
- Claude Code handles sign-in and its folder-trust question itself, inside the pane. The trust question defaults to "No, exit", which ends the session; Blueprint then offers Restart.
- Restarting a tab replaces its terminal. Only a tab's current terminal reports output and its exit, so the replaced one never shows "exited".
- One module per Folder, `TabStarts` in `src/main/terminal/starts.ts` ([#90](https://github.com/karsanda/blueprint/issues/90)), starts and stops its tabs' programs. It holds which start key each tab has now, and hands each hook to that tab's status and then its review. A key from a tab's older start, or from a closed tab, reaches neither. A tab that closes or starts again while its review session starts spawns nothing.
- In the page, one `TabLifecycle` per tab, in `src/renderer/src/terminal/lifecycle.ts` ([#91](https://github.com/karsanda/blueprint/issues/91)), starts, restarts and closes its program. It keeps the conversation to resume until a start succeeds, holds the terminal's state and the Claude status, and says whether closing should ask first. Every tab's state is in one store, `useTabs`, which only the lifecycles write. `TerminalSession` is only the terminal's view.
- `TERM=xterm-256color`, `COLORTERM=truecolor`.
- Claude options from Settings, for [Talk to Claude in a pane](../../usecase/blueprint/talk_to_claude_in_a_pane.md) A6: `parseClaudeOptions` in `src/shared/preferences.ts` splits the text as a shell would, with quotes and backslashes, but expands nothing: no `$VAR`, `~` or globs. The arguments come after Blueprint's own, read at each start, so a running session keeps what it started with. Options Blueprint sets itself (`--session-id`, `--resume`/`-r`, `--continue`/`-c`, `--settings`, `--print`/`-p`, `--fork-session`) are refused in Settings and in main. A saved text this version would refuse reads as no options.
- Resume after reopening: see the section below.
- No Agent SDK: it needs API-key billing. The CLI uses the Developer's own sign-in.

## Several sessions

Detail for [Run several Claude sessions](../../usecase/blueprint/run_several_claude_sessions.md).

- Each Claude tab is one Claude start, with its own session id (`--session-id` for a new conversation, `--resume` for a resumed one), start key and hook settings file. Status, notifications and the review already follow the start key, so they need nothing new.
- Starting: every group that holds a Claude tab gets a `+` header action named "New Claude session". It adds a tab `claude-<n>` titled `Claude <n>` to that group, active and focused. `n` is one more than the highest number among the open Claude tabs and every number opened earlier in the run, so a closed session's number is never reused while Blueprint runs; the first tab, `claude-1`, is titled `Claude`.
- Closing: Claude tabs get a close action (button and middle-click), except the last open Claude tab. An Idle session closes at once. A Working or Needs-you session asks first, in Blueprint's own dialog. Closing ends the program, forgets its start key, clears its status, and ends its review session. Changes still has no close action; shells close as [Workspace](../workspace/notes.md) describes under Several shells.
- Renaming: double-click a Claude tab's title to edit it in place. Enter or leaving the field keeps the new name, Escape the old one; an empty name keeps the old one. The name is the dockview panel title, so the window title, notifications, the Changes pane and the close question all read it, and the layout file saves it.
- Restored layouts accept `claude-<n>` tabs (terminal, kind `claude`). Each resumes its own saved conversation (see Resume after reopening).
- Chromium allows about 16 WebGL contexts. When it drops one, that terminal falls back to xterm's DOM renderer, which `onContextLoss` already handles.
- Launching the built `out/main/index.js` directly (as the hands-on check and the e2e harness do) makes Electron's app name "Electron", so its user data is `~/.config/Electron`, not `~/.config/blueprint`.

### Checked in the real app with several sessions

Real Claude Code 2.1.330 on Haiku, in manual mode, with two sessions in a scratch Git folder.

- Each session wrote its own file. The review tagged one file "Claude" and the other "Claude 2", and the title read "Needs you: Claude 2" while that session waited.
- Both sessions edited `notes.md`. Both tabs showed the overlap mark, each naming the other session.
- Renaming Claude to "api retries" reached the title, the Changes header and the rows, including a Change made before the rename.
- Closing Claude 2 while it worked asked first. After confirming, its tab was gone, the running `claude` processes went from 2 to 1, and both overlap marks cleared.

## Resume after reopening

Detail for [Talk to Claude in a pane](../../usecase/blueprint/talk_to_claude_in_a_pane.md), Slice 2.

- Each Claude tab saves the conversation it continues with the tab itself: the panel parameter `conversation`, holding `{ sessionId, transcript }` from Claude Code's hooks. The layout file saves it like the tab's name. So a layout Blueprint throws away takes its conversations with it, a new `+` tab never inherits one, and a closed tab's conversation goes with the tab.
- Main tells the renderer which conversation a tab continues. A start that resumes keeps the saved one; any other start clears it. The first `UserPromptSubmit` of a session id saves `{ session_id, transcript_path }`, so after `/clear` the tab saves the new conversation at its next prompt. `SessionEnd` with reason `clear` forgets the saved conversation at once: until the next prompt, the new conversation is empty, and reopening starts a new one instead of the one from before `/clear` ([#26](https://github.com/karsanda/blueprint/issues/26)).
- A tab's first start in a run sends its saved conversation. Main resumes with `claude --resume <sessionId> --settings <file>` only when `sessionId` is a UUID and `transcript` is an absolute path to an existing `<sessionId>.jsonl`. Otherwise it starts a new conversation with `--session-id`, and the pane shows a notice that the last conversation could not be found. An id that is not a UUID never reaches Claude Code's arguments.
- Restart after Claude Code exits starts a new conversation, and so does a `+` tab. A first start that fails (for example `claude` is not found) keeps the saved conversation, so Restart after it still resumes. The new conversation is saved at its first prompt, so a tab that never got one starts fresh after reopening.
- Claude Code keeps the session id on `--resume` and redraws the conversation in the pane. `--resume` with `--session-id` fails unless `--fork-session` is given, so a resumed start passes no `--session-id`. Hooks still route by the start key.
- Shells start fresh in restored panes.
- One Blueprint per Folder ([#29](https://github.com/karsanda/blueprint/issues/29)):
  - The Blueprint that opens a Folder first holds it, through a lock file `<user data>/locks/<folderKey>.lock` holding its pid. `folderKey` is the layout file's name: the first 16 hex digits of sha256(Folder path). The file is made with `wx`, so two Blueprints opening the Folder at once cannot both take it.
  - A lock whose pid no longer runs, or that names no pid, is taken over. A pid that runs as another user counts as running.
  - A Blueprint that does not hold the Folder resumes nothing: each tab that had a conversation starts a new one, and the pane says the Folder is open in another Blueprint window. It writes no layout file, and keeps its review in its own run's store (see [Review](../review/notes.md)). It still writes the window's bounds, to `folders.json`, as every Blueprint does: they belong to the window, not to a Folder (see [Several Folders](../folders/notes.md)).
  - The lock goes on quit, and when the Developer closes the Folder. A lock that cannot be written at all leaves Blueprint acting as the holder, as before locks.
  - Since Slice 4 of [Work on several Folders](../../usecase/blueprint/work_on_several_folders.md), a second start with the same user data hands its Folder to the running Blueprint, so two Blueprints rarely meet on one Folder. The lock still guards one left running across an upgrade, which shares the user data but took no single-instance lock.

### Checked against Claude Code 2.1.330

On Haiku, in a scratch Folder:

- `--resume <id>` continued the conversation under the same id: it answered from an earlier prompt, and the interactive pane showed the earlier turns.
- `--resume` of an unknown id printed `No conversation found with session ID: <id>` and exited with code 1.
- `--resume <id> --session-id <other>` failed: `--session-id with --continue or --resume also needs --fork-session.`

### Checked in the real app

Built app, real Claude Code 2.1.330 on Haiku, in a scratch Git folder.

- Two sessions each got a prompt (remember ZEBRA, remember OTTER). The layout saved each tab's `{ sessionId, transcript }`, and the transcript paths were Claude Code's own `~/.claude/projects/<folder>/<id>.jsonl`.
- After reopening, each tab showed its own earlier conversation, never the other's, and each answered its own word when asked. No notice showed.
- With Claude 2's transcript deleted, reopening started a new conversation in Claude 2 with the notice, while Claude 1 still resumed. Dismiss removed the notice.

### Known gaps

- Blueprint only checks that the transcript file exists. If Claude Code still refuses the conversation, the tab shows Claude Code exited (code 1) at that reopen, and Restart starts a new conversation.

## Learning the status

Status comes from four sources: Claude Code's hooks, the keys the Developer types, the session's transcript, and, for the questions Claude Code asks before any hook can fire, its screen. Hooks alone are not enough, because some answers and every refusal fire no hook (see below).

The generated settings file adds HTTP hooks (`"type": "http"`) for `UserPromptSubmit`, `PreToolUse` (matcher `Bash|mcp__.*`), `PermissionRequest`, `PostToolUse` (matcher `*`), `PostToolUseFailure` (matcher `Bash|mcp__.*`), `Notification`, `Stop` and `SessionEnd`. Claude Code POSTs each event's JSON to a local listener on `127.0.0.1` with a random port, and a random token in the `Authorization` header. The timeout is 2 seconds, or 10 for `UserPromptSubmit` and `PreToolUse`: their replies wait for a snapshot (see [Review](../review/notes.md)). The listener answers `204` with no body, so the `PermissionRequest` hook never answers a prompt for the Developer. HTTP hooks need no `curl` and no shell. Blueprint writes one settings file per Claude start. Its hook URL ends in a per-start key (`/hook/<key>`), and that key, not `session_id`, routes hooks to the tab. `session_id` and `transcript_path` only choose the transcript to follow, which changes after `/clear`. The files sit in a private directory, in `$XDG_RUNTIME_DIR` when it is set. They hold the token, so only the Developer can read them, and Blueprint deletes the directory on quit.

A Claude session shows idle once its terminal runs. There is no `SessionStart` hook: Claude Code skips HTTP hooks for that event.

| Signal | Status | Other effect |
| --- | --- | --- |
| `UserPromptSubmit` | working | start following `transcript_path`; unless the prompt is Claude Code's own, take a turn snapshot before replying (see [Review](../review/notes.md)) |
| `PreToolUse` for `Bash` or an MCP tool | none | take a snapshot before replying |
| `PermissionRequest` | Needs you | desktop notification when the window is not focused |
| `Notification`, type `permission_prompt`, `elicitation_dialog`, `elicitation_url_dialog` or `quota_auto_resume_stale` | Needs you | backup for `PermissionRequest`; see [Notification types](#notification-types) |
| `Notification`, any other type | none | |
| `PostToolUse` | working, but never clears Needs you | record the paths Claude touched |
| `PostToolUseFailure` for `Bash` or an MCP tool | none | take the snapshot after the command, like `PostToolUse` |
| `Stop` | idle, or Needs you when `last_assistant_message` ends on a question | refresh the review |
| The Developer types a key in a pane that shows Needs you | working | |
| The transcript gains a line starting `[Request interrupted by user` | idle | |

The next-session key (#124), Ctrl+Shift+Y: each Folder's page tells main its Claude tabs that show Needs you and since when (`setWaiting`, with `Date.now()` from when each began to wait). The key goes to main from whichever page has the keyboard, with that page's active tab as `from` (none from the shell page). `nextWaiting` (`folders/waiting.ts`) sorts every Folder's waiting tabs oldest first and picks the one after `from`, wrapping round. Main then does what a click on that session's notification does: shows its Folder and sends `onFocusTab`, which leaves a zoomed pane and raises a pop-out.

### What Claude Code 2.1.330 sends

Checked on 2026-11-21 with a real session whose hooks logged every event:

- `--settings` hooks add to the Developer's own hooks. A folder's `.claude/settings.json` hooks still fired beside them.
- No hook fires before the Developer accepts the folder-trust question.
- HTTP hooks work, and a header value reaches the listener as written. Claude Code skips HTTP hooks for `SessionStart` and `Setup`.
- When the listener is gone, Claude Code finishes its turn as usual, with no error.
- `PermissionRequest` fires the moment a prompt appears, both for a tool permission and for an `AskUserQuestion` question. In auto mode it does not fire for actions the classifier approves.
- `Notification` with type `permission_prompt` follows about 10 seconds later, and only if the prompt is still open.
- `Notification` with type `idle_prompt` fires about 60 seconds after a turn ends. It must not mark Needs you.
- Approving a prompt fires nothing. The next hook is `PostToolUse`, once the tool finishes, which can be minutes later. Hence the typing rule.
- Refusing a prompt (Esc or "No") and pressing Esc mid-turn end the turn with no hook at all: no `Stop`, no `PermissionDenied`, and no later `idle_prompt`. The transcript is the only trace. It gains a user entry `[Request interrupted by user for tool use]` or `[Request interrupted by user]`.
- `/clear` starts a new session id and a new transcript. `SessionEnd` fires with reason `clear`, and the next prompt's hooks carry the new id. Compaction keeps the same id. Checked on Claude Code 2.1.332 on 2026-11-29: an HTTP `SessionEnd` hook got `/clear` with reason `clear` and the old session id, while an HTTP `SessionStart` hook got nothing.
- `SubagentStop` fires right after `Stop` for Claude Code's own background agents. It carries no status.
- Claude Code waits for the reply to a `UserPromptSubmit` or `PreToolUse` hook, up to its timeout. With the reply held 8 seconds, the first edit came 2.5 seconds after it. Past the timeout, Claude Code goes on silently.
- `UserPromptSubmit` also fires for Claude Code's own messages, with the message as `prompt`: `<task-notification>` when a background command ends, and `<agent-message from="…">` when a subagent hands back. No field tells them from a typed prompt.
- A subagent's tool hooks carry the session's `session_id`, plus `agent_id` and `agent_type`.
- `Bash` with `run_in_background` fires `PostToolUse` when the command starts, not when it ends.
- A `Bash` command that fails fires `PostToolUseFailure` instead of `PostToolUse`, with the same `tool_use_id`.
- These last four were checked with `claude -p`, on Haiku.
- The built app showed part of it again:
  - The file of a failing `Bash` command counted as Claude's, so `PostToolUseFailure` arrived.
  - A background subagent's write counted as Claude's, in a later turn.
  - The late file of a background command counted as outside Claude.
  - This turn did not reset when the background command ended.
- The Agent tool can run a subagent in the background. Its tool hooks and permission prompts then arrive after the turn that started it ended.

### Questions in plain text

Claude Code sometimes asks the Developer in plain text and ends its turn ([#16](https://github.com/karsanda/blueprint/issues/16)). No hook says it waits, but `Stop` carries `last_assistant_message`, the text of Claude's final response (Claude Code's hooks reference). When its last line ends in a question mark, past closing Markdown or quote marks such as `**`, `)` or `”`, the session shows Needs you instead of idle, with the desktop notification. A question earlier in the text, followed by a statement, does not count.

Checked with the real Claude Code 2.1.330 on 2026-11-22 (`claude -p` on Haiku): asked to reply with one question, its `Stop` carried `"last_assistant_message": "Which colour do you prefer?"`.

### Questions before any hook

Claude Code holds back every hook until the Developer accepts the folder-trust question, and no hook reports the sign-in either ([#16](https://github.com/karsanda/blueprint/issues/16)). So Blueprint reads the Claude tab's screen: the rows below the scrollback, as xterm shows them, joined, without whitespace and in lower case, at most every 100 ms after output is parsed. Once the screen shows one of these questions, the session shows Needs you. Once none does, it shows idle: after the trust question or a sign-in, Claude Code waits at its input. A start that lands after the question was drawn checks the screen once more.

- `Is this a project you created or one you trust?`: the folder-trust question.
- `Choose the text style that looks best with your terminal`: the first screen of a signed-out first run.
- `Select login method`: the sign-in.

Checked with the real Claude Code 2.1.332 on 2026-11-29, in a pseudo-terminal: the trust question in a new folder, and the two others with `CLAUDE_CONFIG_DIR` set to an empty folder. Claude Code draws their spaces with cursor moves, so the raw output has none; xterm's rows do. If Claude Code rewords a question, that session shows idle again, as before, and the screen test in `status.spec.ts` keeps the fake's copy of the trust question.

### An MCP server asking for input

Checked with the real Claude Code 2.1.330 on 2026-11-22 ([#17](https://github.com/karsanda/blueprint/issues/17)): interactive, in a pseudo-terminal, on Haiku, with an MCP server whose tool asks "Which colour do you prefer?" through `elicitation/create`. The tool was allowed beforehand.

- The dialog showed 4.1 s after the start. `PreToolUse` for the tool arrived at the same moment, then nothing until `Notification` with type `elicitation_dialog` and message "Claude Code needs your input", at 10.1 s. So Needs you shows about 6 seconds after the dialog. No hook arrives sooner that only a question would send.
- No `PermissionRequest` fired for the question. A tool not allowed yet asks permission first, which shows Needs you as any permission prompt does.
- Esc cancelled the dialog. `Notification` with type `elicitation_response` (`Elicitation response for server "ask": cancel`) followed, then `PostToolUse` and `Stop`. The Developer's key already moves the session off Needs you (see Rules).

### Notification types

Chosen from Claude Code's [hooks reference](https://code.claude.com/docs/en/hooks) on 2026-12-12 ([#53](https://github.com/karsanda/blueprint/issues/53)). Only `permission_prompt` and `elicitation_dialog` have been seen firing in a real session.

- `elicitation_url_dialog` shows Needs you: an MCP server asks the Developer to open a URL, after the same six seconds without typing as `elicitation_dialog`.
- `quota_auto_resume_stale` shows Needs you: a usage limit reset while the computer slept for more than about 30 minutes, and Claude Code waits for Enter instead of going on. The Developer's key moves the session off Needs you.
- `agent_needs_input` shows nothing: the session that waits is a background one in agent view, not the one in the tab, and the type also covers a notice about auto mode's charges.
- The rest (`idle_prompt`, the `auth_*`, `elicitation_complete` and `elicitation_response`, `agent_completed`, the other `quota_auto_resume_*` and `plugin_notification`) say nothing waits.

### Blocked hooks

Some of Claude Code's settings keep Blueprint's hooks from running ([#15](https://github.com/karsanda/blueprint/issues/15)). The status then never changes, and the review cannot tell Claude's Changes. When a Claude session starts, main reads the settings files and the pane names what blocks the hooks, with a Dismiss button. The rules follow Claude Code's settings reference (checked 2026-11-22):

- `allowManagedHooksOnly`, a managed-only key: any managed file setting it true blocks every hook not managed.
- `disableAllHooks`: the value of the strongest scope that sets it counts, in the order managed, `.claude/settings.local.json`, `.claude/settings.json`, then the user's `settings.json`. Within managed settings a later drop-in wins. A project's `false` overrides the user's `true`.
- `allowedHttpHookUrls`: lists from every file merge. When any file sets it, a hook runs only if its URL matches one pattern, where `*` stands for any text.
- Files: `/etc/claude-code/managed-settings.json` on Linux and `/Library/Application Support/ClaudeCode/managed-settings.json` on macOS, each followed by the `*.json` files of `managed-settings.d` beside it, in name order, hidden ones left out. The user's file is in `$CLAUDE_CONFIG_DIR`, or else `~/.claude`.
- Known gap: settings from a macOS configuration profile or from the organization's server cannot be read, so they are not checked.
- Checked with the real Claude Code 2.1.330 on 2026-11-22 (`claude -p` on Haiku, with HTTP hooks given with `--settings`, as Blueprint gives them):
  - a Folder's `.claude/settings.json` with `"disableAllHooks": true`: no hook arrived. The same run in a plain Folder got `UserPromptSubmit` and `Stop`;
  - a Folder's `.claude/settings.local.json` with `"allowedHttpHookUrls": ["https://hooks.example.com/*"]`: no hook arrived;
  - with `["http://127.0.0.1:*"]` instead: both hooks arrived. Blueprint's own reading gives the same verdicts.
  - `allowManagedHooksOnly` was not checked: it needs a managed settings file, which only an administrator writes.

### Rules

- Only keys the Developer types count. Focus and mouse reports that the terminal sends on its own do not, or clicking a pane would clear Needs you.
- `PostToolUse` never clears Needs you. A parallel tool can finish while a prompt for another tool is still open.
- The transcript format is not documented. Blueprint relies only on the interrupt text, and only on lines added after it starts following the file. The interrupt is a `user` entry whose content is a list of text parts. A prompt is stored as plain text, so a prompt with the same words does not count.
- The file watcher takes its own first reading a moment after following starts. So the follower does one catch-up read after one poll interval. Without it, growth in that gap is never reported.

### Checked in the real app

Checked on 2026-11-21 with the built app, Claude Code 2.1.330 in manual mode, and the window treated as not in front:

- A permission prompt showed Needs you on the tab, the pane and the title bar. The prompt stayed open, so the hook did not answer it.
- The app recorded one notification, with the intended copy, for each change to Needs you.
- Approving with Enter showed Working at once, through the typing rule. Idle followed when the turn ended.
- Refusing with Esc reached Idle in about 0.2 seconds, through the transcript. Esc mid-turn took about 0.3 seconds.
- An `AskUserQuestion` question showed Needs you, and answering it showed Working, then Idle.
- The session stayed Idle for 75 seconds after a turn, so `idle_prompt` is ignored.
- The folder's own hooks still ran beside Blueprint's.
- After `/clear`, a permission prompt still showed Needs you. Refusing it reached Idle, and a finished turn showed Idle.

## Working copies

Retired before it was built (2026-11-22), kept in case it returns: detail for [Give a session its own working copy](../../usecase/blueprint/give_a_session_its_own_working_copy.md). A working copy is a Git worktree on a branch of its own. The decisions are in the use case; this is how they would be met. Today the Developer gets the same apart by hand: `git worktree add ../<project>-b`, then `blueprint ../<project>-b`, a Folder of its own.

- Blueprint makes the worktree itself (`git worktree add -b <branch> <path> HEAD`), not Claude Code:
  - Blueprint then knows the path and the branch before Claude starts. The review takes the session base there before Claude's first edit, as it does in the Folder, and the tab shows the branch at once.
  - Claude Code 2.1.330's own `-w, --worktree [name]`, checked on 2026-11-22: it made `.claude/worktrees/<name>` inside the repository, on branch `worktree-<name>`, locked. It stayed after the session ended, and the Folder's `git status` showed `.claude/` as untracked, so the review would list it as a Change.
- Place: `<user data>/working-copies/<folderKey>/<tab id>`, outside the Folder, where neither `git status` nor the review sees it. `folderKey` is the layout file's name. The tab shows the path.
- Branch: `blueprint/<tab id>`, such as `blueprint/claude-2`; another number when that branch exists. A renamed tab keeps its branch.
- The copy starts from the Folder as it is. After `git worktree add` at `HEAD`, Blueprint writes the Folder's current snapshot tree into the worktree: tracked changes, deletions and untracked files Git does not ignore. It commits that tree on the copy's branch as its starting point. Git in the copy then shows only the session's own work, a kept branch holds the work, and the base survives runs in the repository. Side effect: the Folder's uncommitted work at that moment sits in a commit in the Developer's local repository.
- Copy list: a file at the Folder's root, one path or glob per line, `#` for comments, as in `.gitignore`. Before choosing its name, check whether Claude Code reads such a file for its own worktrees; if it does, use the same name and format. Listed files are copied after the snapshot tree is written. A listed path Git tracks is skipped.
- Claude starts with the worktree as its working directory. Hooks, the transcript (`~/.claude/projects/<worktree>/<id>.jsonl`) and resume all follow from that: a resumed session must start in the same worktree. The tab saves the worktree path beside its conversation.
- The review gives each session in a worktree its own snapshot store, read against the worktree; the worktree has its own index and `HEAD`.
- Taking the work: the difference between the starting commit and the worktree's current state is applied to the Folder with a three-way merge, after a check run first that changes nothing. A clash is the same lines changed on both sides; edits to different parts of a file merge. When any file clashes, nothing is applied and the files are named. Applied changes stay uncommitted, staged nowhere. A take moves the starting point to what was taken.
- Catch up: the Folder's changes since the starting point are merged into the copy, clashes marked there, and the starting point moves to the Folder's state. A merge by hand would not do: the next take would clash on the same lines again.
- A new session works in the Folder whenever no open Claude tab works there. Discarding the last Claude tab's copy restarts that tab in the Folder.
- No guard against writes into the Folder: Claude Code asks before writing outside its working directory, and the copy is outside the Folder. Bash commands cannot be guarded.
- Removing: `git worktree remove --force` and `git branch -D`, only after the Developer confirms a discard, or after the work was taken.
- The first session never gets a worktree, and neither does any session when the Folder is not under Git.
- Left to the builder: how the tab shows the branch and the path; what Take and Discard look like, and where; and how a kept copy whose session closed can be found again.

## Open checks

- Two windows on one Folder with the real Claude Code (see One Blueprint per Folder) are not yet checked by hand. A real desktop notification on GNOME, clicking it to focus the session ([#18](https://github.com/karsanda/blueprint/issues/18)), and a click raising the pop-out window that holds the session ([#44](https://github.com/karsanda/blueprint/issues/44)) were checked by hand on 2026-12-12.
- The merge check used a folder's settings, not the Developer's `~/.claude/settings.json`. Both go through the same merge, so it should hold. The real-app check used a folder's settings again.
