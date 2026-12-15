---
type: Usecase
title: Act on a changed file
labels: [review]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Operating system
Extend: Review what Claude changed
status: draft
---

# Act on a changed file

**Goal.** The Developer takes a Change from the list to their editor, their file manager or a prompt, without looking for the file.

For example, Claude changed a config file, and the Developer wants to tweak one value by hand. They right-click it in Changes and pick Open. Later they copy another file's path to paste into their next prompt.

### Description

Each Change in the list has a menu, by right-click or by a button on the row. Blueprint never changes the file itself: putting a file back is left to Claude Code or Git, which know what else changed with it.

---

## Basic Flow

1. Developer opens the menu of a Change in the list.
2. System offers Open, Show in folder and Copy path.
3. Developer picks Open.
4. Operating system opens the file in the desktop's app for it.

## Alternative Flows

- **A1. Show in folder:** At step 3, Developer picks Show in folder. Operating system shows the file manager, with the file selected.

- **A2. Copy path:** At step 3, Developer picks Copy path. System copies the file's path from the Folder's root, ready to paste in a shell or a prompt.

- **A3. A deleted file:** At step 2, the Change is a deleted file. System offers only Copy path.

- **A4. No app for the file:** At step 4, the desktop has no app for the file. System says in the pane that it could not open the file.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. A menu on each Change | Basic Flow, A1, A2, A3, A4 | 2 of 2 | 5 |

### Slice 1: A menu on each Change

**Covers:** Basic Flow, A1, A2, A3, A4.

**Work items:**

- [x] A menu on each Change, by right-click and by a button on the row ([#126](https://github.com/karsanda/blueprint/issues/126))
- [x] Open, Show in folder and Copy path, for files in the list only ([#126](https://github.com/karsanda/blueprint/issues/126))

**Test cases:**

- Given a Change in the list, when the Developer right-clicks it and picks Open, then the operating system opens that file.
- Given a Change in the list, when the Developer picks Show in folder from its menu button, then the file manager shows that file.
- Given a Change in a subfolder, when the Developer picks Copy path, then the clipboard holds its path from the Folder's root.
- Given a deleted file in the list, when the Developer opens its menu, then only Copy path can be picked.
- Given the desktop has no app for the file, when the Developer picks Open, then the pane says it could not open it.

---

## Decisions

- No Undo in the menu, decided with the Developer on 2026-12-15 ([#126](https://github.com/karsanda/blueprint/issues/126)). Putting a file back throws work away, and a file both Claude and the Developer changed has no single right answer. Claude Code and Git handle that.
- Open uses the desktop's app for the file, not the editor the Developer's shell names. Blueprint often starts from the desktop, where no editor is named, or the named one runs only in a terminal.

## Terms

None beyond the glossary.

## Resources

- Notes: [Review](../../domain/review/notes.md), "Act on a changed file"
- Related: [Review what Claude changed](review_what_claude_changed.md)
