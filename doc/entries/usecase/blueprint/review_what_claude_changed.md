---
type: Usecase
title: Review what Claude changed
labels: [review]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Git
status: draft
---

# Review what Claude changed

**Goal.** The Developer sees which files Claude changed in a turn and how, without opening an editor.

Changes count from the moment the Developer sent the prompt. Edits the Developer made earlier stay out of the way. Before the first prompt, This turn says there is no prompt yet. System never writes into the Folder's Git repository.

---

## Basic Flow

1. Developer sends a prompt to a Claude session.
2. System records the state of the Folder at that moment.
3. Claude Code changes files during the turn.
4. System lists each Change since the prompt, with the session that made it. Files that Claude's shell commands change count as Claude's.
5. Developer picks a Change.
6. System shows the difference in the same pane as the list, with Claude's changes marked as revisions.
7. Developer reads the difference and continues the conversation.

## Alternative Flows

- **A1. This session:** At step 4, Developer chooses This session. System lists every Change since the session started, also after a /clear, and after a reopen that resumes it.

- **A2. Changed outside Claude:** At step 4, a Change came from the Developer or a tool, such as a formatter. System marks it as changed outside Claude, without a revision cloud.

- **A3. The file changes again:** At step 6, the file changes again. System updates the list and the difference.

- **A4. New, deleted or binary file:** At step 6, System shows the whole new file or the whole removed file. For a binary file, System says it is binary. A file stored with Git LFS counts as binary.

- **A5. The Folder is not under Git:** At step 2, Git cannot record the Folder. System explains that review needs Git.

- **A6. Git reads the Folder slowly:** At step 2, Git takes longer than System waits, and Claude Code goes on. Claude's first changes may be in the record. System lists the Changes and says Claude's first changes may be missing.

- **A7. Resize the list:** At step 6, Developer drags the line between the list and the difference, or moves it with the arrow keys. System resizes both. They keep their sizes when the Folder opens again.

- **A8. Git brings in commits:** At step 4, the Developer or Claude Code pulls, rebases or switches branch. System leaves out the files Git wrote for it. A change made before it stays listed, also after a commit.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. This turn | Basic Flow, A2, A3, A4, A5 | 6 of 6 | 6 |
| 2. This session | A1 | 2 of 2 | 3 |
| 3. Slow Folders | A6 | 1 of 1 | 1 |
| 4. One pane | Basic Flow steps 4 to 6, A7 | 3 of 3 | 6 |
| 5. Long lines | Basic Flow step 6 | 1 of 1 | 1 |
| 6. Pulls | A8 | 1 of 1 | 1 |

### Slice 1: This turn

**Covers:** Basic Flow, A2, A3, A4, A5.

**Work items:**

- [x] Record the Folder's state on each prompt
- [x] List each Change since the prompt, with who made it
- [x] Show the difference with revision clouds on Claude's changes
- [x] Refresh the list and the difference when files change
- [x] Count Changes made through another program's tool as Claude's ([#21](https://github.com/karsanda/blueprint/issues/21))
- [x] List files stored with Git LFS, as binary ([#22](https://github.com/karsanda/blueprint/issues/22))

**Test cases:**

- Given the Developer sent a prompt, when Claude edits two files, then the list shows exactly those two files.
- Given the Developer edited a file before the prompt, when Claude edits another file, then only Claude's file is listed.
- Given a formatter changes a file mid-turn, when the Developer views the list, then it shows as changed outside Claude.
- Given a listed file, when the Developer picks it, then the difference shows its added and removed lines.
- Given the Folder is not under Git, when the Developer opens the review, then System explains that review needs Git.
- Given Claude Code changes a file through another program's tool, when the Developer views the list, then it shows as Claude's.

### Slice 2: This session

**Covers:** A1.

**Work items:**

- [x] Switch the list between This turn and This session
- [x] Keep This session's Changes when a reopen resumes the session ([#27](https://github.com/karsanda/blueprint/issues/27))

**Test cases:**

- Given two prompts in one session, when the Developer chooses This session, then Changes from both turns are listed.
- Given a session's Changes, when the Developer reopens the Folder, then This session still lists them as Claude's.
- Given a session's Changes, when the Developer clears the conversation, then This session still lists them.

### Slice 3: Slow Folders

**Covers:** A6.

**Work items:**

- [x] Say when Claude's first changes may be missing ([#23](https://github.com/karsanda/blueprint/issues/23))

**Test cases:**

- Given Git reads the Folder slowly, when the Developer sends a prompt, then Changes says Claude's first changes may be missing.

### Slice 4: One pane

The list and the difference share one pane. The list sits beside the difference when the pane is wide, and above it when the pane is narrow.

**Covers:** Basic Flow steps 4 to 6, A7.

**Work items:**

- [x] Show the list and the difference in one pane, beside or above by the pane's width ([#35](https://github.com/karsanda/blueprint/issues/35))
- [x] Resize the list against the difference, and keep the sizes per Folder ([#35](https://github.com/karsanda/blueprint/issues/35))
- [x] Turn a layout saved with Changes and Difference apart into one pane ([#35](https://github.com/karsanda/blueprint/issues/35))

**Test cases:**

- Given a listed file, when the Developer picks it, then its difference shows and the list stays in view.
- Given a wide pane, when the Developer narrows it, then the list moves above the difference.
- Given the list and the difference, when the Developer drags the line between them, then both resize.
- Given the Developer resized them while narrow, when the pane widens and narrows again, then the narrow sizes return.
- Given resized list and difference, when the Developer reopens the Folder, then both keep their sizes.
- Given a layout saved with Changes and Difference apart, when the Developer reopens the Folder, then one pane holds both.

### Slice 5: Long lines

A line wider than the pane wraps beside its line numbers, as on GitHub and GitLab. The difference never scrolls sideways.

**Covers:** Basic Flow step 6.

**Work items:**

- [x] Wrap long lines in the difference, and drop its sideways scroll

**Test cases:**

- Given a line wider than the pane, when the Developer picks its file, then it wraps and nothing scrolls sideways.

### Slice 6: Pulls

A pull brings in a teammate's commits. Their files are not the Developer's to review here.

**Covers:** A8.

**Work items:**

- [x] Leave out the files a pull, a rebase or a checkout writes ([#120](https://github.com/karsanda/blueprint/issues/120))

**Test cases:**

- Given Claude changed a file, when the Developer pulls commits into the Folder, then the files the pull brought in are not listed.

---

## Known gaps

- Claude Code can leave a command running in the background. Files it changes later show as changed outside Claude.
- A file the Developer edits while Claude Code runs or awaits a command or another program's tool counts as Claude's.
- A file that both Claude Code and the Developer changed shows as Claude's.
- A file that a pull also changes after someone changed it lists the pull's lines too.
- A file changed and committed in the middle of a pull, before System reads the Folder again, may be left out.

## Terms

- Revision cloud: the scalloped outline drawn around Claude's changes in a difference, as on a revised technical drawing.

## Resources

- Notes: [Review](../../domain/review/notes.md)
- Related: [Run several Claude sessions](run_several_claude_sessions.md), [Act on a changed file](act_on_a_changed_file.md), which extends this one
