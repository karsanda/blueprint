---
type: Usecase
title: Run commands in a shell pane
labels: [shell]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Operating system
status: draft
---

# Run commands in a shell pane

**Goal.** The Developer runs commands in the Folder without leaving Blueprint.

The shell is the Developer's own, with their usual prompt, aliases and programs. Blueprint keeps only its own keys; every other key reaches the shell and its programs.

---

## Basic Flow

1. Developer opens a shell in a pane.
2. System starts the Developer's own shell in the Folder.
3. Developer runs commands and reads their output.
4. Developer uses full-screen programs, such as an editor or a process monitor.
5. Developer copies and pastes text between the shell and other tabs.

## Alternative Flows

- **A1. The shell exits:** At any step, the shell exits. System keeps its output and offers to start a new shell in the same tab.

- **A2. The pane changes size:** At any step, Developer resizes the pane or the window. The shell and its programs redraw to fit.

- **A3. Another shell:** At step 1, a shell is already open. Developer opens one more shell. System opens it in a new tab, named with the next number, like Shell 2. System never reuses a closed shell's number. Every pane that holds a shell offers to open another there. See [Arrange my panes](arrange_my_panes.md).

- **A4. Rename a shell:** At any step, Developer renames a shell's tab, such as "dev server". The tab keeps that name after the Folder reopens.

- **A5. Close a shell:** At any step, Developer closes a shell's tab. System asks to confirm first while a program runs in it. A shell at its prompt, or one that exited, closes at once. The last shell has no close action. System puts the keyboard in the tab that takes its place.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. A shell in the window | Basic Flow, A1, A2 | 3 of 3 | 6 |
| 2. More than one shell | A3, A4, A5 | 4 of 4 | 6 |

### Slice 1: A shell in the window

**Covers:** Basic Flow, A1, A2.

**Work items:**

- [x] Start the Developer's shell in the Folder, in the Blueprint look ([#1](https://github.com/karsanda/blueprint/issues/1))
- [x] Copy and paste with the usual terminal keys ([#1](https://github.com/karsanda/blueprint/issues/1))
- [x] Offer a new shell when it exits ([#1](https://github.com/karsanda/blueprint/issues/1))

**Test cases:**

- Given a Folder is open, when the Developer opens a shell, then it starts in that Folder.
- Given a shell, when the Developer runs a full-screen program, then it fills the tab and responds to keys.
- Given a shell, when the Developer pastes text, then the shell receives that text.
- Given a shell, when it exits, then System offers a new shell in the same tab.
- Given selected text in a shell, when the Developer presses the usual copy key, then the text is on the clipboard.
- Given a program in a shell, when the Developer presses a key Blueprint does not use, then the program receives it.

### Slice 2: More than one shell

**Covers:** A3, A4, A5.

**Work items:**

- [x] Open another shell in a new tab, and bring every shell tab back when the Folder reopens ([#13](https://github.com/karsanda/blueprint/issues/13))
- [x] Rename a shell's tab ([#13](https://github.com/karsanda/blueprint/issues/13))
- [x] Close a shell's tab, and confirm first while a program runs in it ([#13](https://github.com/karsanda/blueprint/issues/13))
- [x] Keep the last shell open, and never reuse a closed shell's number ([#13](https://github.com/karsanda/blueprint/issues/13))

**Test cases:**

- Given one shell is open, when the Developer opens another, then it opens in a new tab.
- Given a shell that runs a program, when the Developer closes its tab, then System asks to confirm.
- Given a shell at its prompt or one that exited, when the Developer closes its tab, then it closes without a question.
- Given one shell and no close action, when the Developer opens a second, then both tabs can close.
- Given Shell 2 closed, when the Developer opens another shell, then it opens as Shell 3.
- Given a renamed shell, when the Developer reopens the Folder, then the shell keeps its name.

---

## Resources

- Notes: [Workspace](../../domain/workspace/notes.md)
