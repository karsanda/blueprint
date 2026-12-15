---
type: Usecase
title: Check which versions I run
labels: [workspace]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Claude Code, Operating system
status: draft
---

# Check which versions I run

**Goal.** The Developer sees which Blueprint and which Claude Code they run, to report a problem or to check for an update.

For example, a Claude session behaves oddly. Before the Developer writes an issue, they open Settings and copy the versions from About into it.

---

## Basic Flow

1. Developer opens Settings from the window's header.
2. System shows About, with Blueprint's version and the Operating system it runs on.
3. System asks Claude Code for its version.
4. System shows Claude Code's version and where System found it.
5. Developer reads or selects the versions they need.

## Alternative Flows

- **A1. Claude Code is missing:** At step 3, System cannot find Claude Code. At step 4, System says so in About.

- **A2. Claude Code does not answer:** At step 3, Claude Code gives no version within a few seconds. At step 4, System shows where it found Claude Code and says its version is unknown.

- **A3. Attach the log:** At step 5, the Developer needs more for a report. System names the log of this launch in About. Developer asks to see it, and System shows the file in its folder. The log holds the versions, the Folders, each Claude session's and shell's start and exit, and System's warnings and errors. It never holds what a terminal shows, a prompt or a file.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. About in Settings | Basic Flow, A1, A2 | 1 of 1 | 2 |
| 2. The log | A3 | 1 of 1 | 3 |

### Slice 1: About in Settings

**Covers:** Basic Flow, A1, A2.

**Work items:**

- [x] About in Settings: Blueprint's version, the Operating system, and Claude Code's version and place

**Test cases:**

- Given Claude Code is installed, when the Developer opens Settings, then About shows Blueprint's version and Claude Code's version.
- Given Claude Code is missing, when the Developer opens Settings, then About says Blueprint cannot find Claude Code.

### Slice 2: The log

A bug report needs more than versions: what Blueprint did before the problem. Started from the desktop, nothing kept Blueprint's warnings.

**Covers:** A3.

**Work items:**

- [x] Keep a log per launch, the last five kept, and name it in About ([#121](https://github.com/karsanda/blueprint/issues/121))

**Test cases:**

- Given Blueprint started, when the Developer opens Settings, then About names this launch's log, which holds the versions.
- Given a Claude session printed text and exited, when the Developer reads the log, then it shows the exit code and none of the text.
- Given About names the log, when the Developer picks Show log, then System shows the log file in its folder.

---

## Terms

- About: the part of Settings that shows which versions run, and names the log.
- Log: a file per launch of what System did, for a bug report.

## Resources

- Notes: [Workspace](../../domain/workspace/notes.md), "About in Settings"
- Related: [Talk to Claude in a pane](talk_to_claude_in_a_pane.md)
