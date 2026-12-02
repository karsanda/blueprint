---
type: Usecase
title: Work on several Folders
labels: [workspace]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Claude Code, Operating system
status: draft
---

# Work on several Folders

**Goal.** The Developer keeps several Folders open in one window and switches between them, while Claude keeps working in each.

For example, the Developer works on two repositories in parallel. While Claude Code works in one, the Developer switches to the other to check on its Claude session. When the first one needs them, they switch back.

### Description

The sidebar sits at the window's left edge. It lists the open Folders, each with its Claude sessions' status, and the recent Folders below them. The window shows one open Folder at a time. The others keep running out of sight.

---

## Basic Flow

1. Developer works on a Folder in Blueprint.
2. Developer chooses to add a Folder in the sidebar.
3. Operating system shows the folder picker, and Developer picks another Folder.
4. System shows the new Folder in the window, with its own layout, Claude sessions and shells.
5. Developer gives Claude Code a task there.
6. Developer picks the first Folder in the sidebar.
7. System shows the first Folder as the Developer left it, popped-out panes too. The other Folder's popped-out panes hide, and Claude Code keeps working there. When the Developer brings back a hidden Folder's pop-out window, System shows its Folder.
8. System marks the other Folder in the sidebar as Needs you when its Claude session waits. A working Folder shows as working; a Folder with no running session has no mark.
9. Developer picks that Folder in the sidebar.
10. System shows it, and Developer answers Claude Code there.

## Alternative Flows

- **A1. The Folder is already open:** At step 3, Developer picks a Folder that is already open. System shows that Folder instead of opening it again.

- **A2. Close a Folder:** At any step, Developer closes an open Folder in the sidebar. System ends its Claude sessions and shells, and asks first while a Claude session works or a shell runs a program. System shows another open Folder, or the start screen when none is left. The closed Folder joins the recent Folders.

- **A3. The notification comes from another Folder:** At step 9, Developer clicks the desktop notification instead. System shows that Folder and gives its Claude session the keyboard. If the session is in a pop-out window, that window comes forward too. See [Know when Claude needs me](know_when_claude_needs_me.md).

- **A4. Hide the sidebar:** At any step, Developer hides the sidebar. The panes take its width, and a thin strip stays. The strip still marks a Folder that needs the Developer. Developer shows the sidebar again from the strip. System remembers whether the sidebar was shown.

- **A5. Use the keyboard:** At steps 2, 6 and 9, Developer uses keys instead of the mouse: to add a Folder, to show another open Folder, and to hide or show the sidebar. These keys work on the start screen too.

- **A6. Reopen a recent Folder:** At step 2, Developer picks a Folder from the recent Folders. System opens it as at step 4, without the folder picker. A recent Folder that no longer exists leaves the list. Developer can take a Folder out of the list. The start screen lists the recent Folders too.

- **A7. Open a Folder from the command line:** At step 2, Developer opens a Folder from a terminal while Blueprint runs. System adds it to the running Blueprint and shows it. No second Blueprint starts.

- **A8. Reopen Blueprint:** Developer quits Blueprint with several Folders open. Closing the window quits Blueprint the same way. When Developer starts Blueprint again, System opens the same Folders and shows the one shown last. Each Folder resumes its conversations, as in [Talk to Claude in a pane](talk_to_claude_in_a_pane.md).

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. Several Folders in one window | Basic Flow steps 1 to 7, A1, A2 | 4 of 4 | 6 |
| 2. Know which Folder needs me | Basic Flow steps 8 to 10, A3 | 2 of 2 | 4 |
| 3. Hide the sidebar, and keys | A4, A5 | 2 of 2 | 4 |
| 4. Recent Folders and reopening | A6, A7, A8 | 3 of 3 | 6 |

### Slice 1: Several Folders in one window

**Covers:** Basic Flow steps 1 to 7, A1, A2.

**Work items:**

- [x] Run each open Folder in the one window, with the sidebar listing the open Folders ([#32](https://github.com/karsanda/blueprint/issues/32))
- [x] Add a Folder through the folder picker, and switch Folders from the sidebar ([#32](https://github.com/karsanda/blueprint/issues/32))
- [x] Keep a Folder's sessions and shells running while another Folder shows, and hide its popped-out panes ([#32](https://github.com/karsanda/blueprint/issues/32))
- [x] Close a Folder, asking first while it works ([#32](https://github.com/karsanda/blueprint/issues/32))

**Test cases:**

- Given a Folder is open, when the Developer adds another Folder, then the window shows it with a Claude session there.
- Given two open Folders, when the Developer shows the first again, then its tabs and their output are as they were.
- Given a shell runs a program in one Folder, when the Developer shows another Folder, then the program keeps running.
- Given an open Folder, when the Developer adds it again, then System shows it and opens no second copy.
- Given a Folder has a popped-out pane, when the Developer shows another Folder, then that pane's window hides until its Folder shows again.
- Given Claude works in the shown Folder, when the Developer closes it and confirms, then its programs end and another open Folder shows.

### Slice 2: Know which Folder needs me

**Covers:** Basic Flow steps 8 to 10, A3.

**Work items:**

- [x] Mark each open Folder in the sidebar with its Claude sessions' status ([#32](https://github.com/karsanda/blueprint/issues/32))
- [x] Show the Folder a notification comes from when the Developer clicks it ([#32](https://github.com/karsanda/blueprint/issues/32))

**Test cases:**

- Given two open Folders, when a Claude session in the hidden one needs the Developer, then the sidebar marks that Folder as Needs you.
- Given two open Folders, when a Claude session in the hidden one starts working, then the sidebar marks that Folder as working.
- Given a hidden Folder's session needs the Developer, when the Developer clicks its notification, then System shows that Folder and focuses that session.
- Given a hidden Folder's Claude session ended, when the Developer looks at the sidebar, then that Folder has no mark.

### Slice 3: Hide the sidebar, and keys

**Covers:** A4, A5.

**Work items:**

- [x] Hide the sidebar to a thin strip, show it again, and remember which ([#32](https://github.com/karsanda/blueprint/issues/32))
- [x] Keys to add a Folder, show another open Folder, and hide or show the sidebar ([#32](https://github.com/karsanda/blueprint/issues/32))

**Test cases:**

- Given the sidebar shows, when the Developer hides it, then the panes take its width and the strip stays.
- Given the sidebar is hidden, when a hidden Folder's session needs the Developer, then the strip marks it.
- Given the sidebar is hidden, when the Developer reopens Blueprint, then the sidebar is still hidden.
- Given two open Folders, when the Developer presses the key for the second Folder, then the window shows it.

### Slice 4: Recent Folders and reopening

**Covers:** A6, A7, A8.

**Work items:**

- [x] List the recent Folders in the sidebar and on the start screen, and open one with a click ([#32](https://github.com/karsanda/blueprint/issues/32))
- [x] Add a Folder opened from the command line to the running Blueprint ([#32](https://github.com/karsanda/blueprint/issues/32))
- [x] Reopen the Folders that were open when Blueprint quit ([#32](https://github.com/karsanda/blueprint/issues/32))

**Test cases:**

- Given the Developer closed a Folder, when they pick it from the recent Folders, then it opens with its layout and conversations.
- Given a recent Folder was deleted, when the sidebar lists the recent Folders, then that Folder is not there.
- Given Blueprint runs, when the Developer opens a Folder from the command line, then the running window shows it and no second Blueprint starts.
- Given two open Folders, when the Developer quits and starts Blueprint again, then both open and the last one shown shows.
- Given two open Folders, when the Developer closes the window, then Blueprint quits and saves both layouts.
- Given a recent Folder, when the Developer takes it out of the list, then the list no longer shows it.

---

## Terms

- Sidebar: the strip at the window's left edge that lists the open and recent Folders.
- Open Folder: a Folder whose Claude sessions and shells run in Blueprint, whether the window shows it or not.
- Recent Folder: a Folder that was open in Blueprint before and is not open now.

## Resources

- Notes: [Several Folders](../../domain/folders/notes.md)
- Issue: [#32](https://github.com/karsanda/blueprint/issues/32)
- Related: [Arrange my panes](arrange_my_panes.md), [Know when Claude needs me](know_when_claude_needs_me.md), [Talk to Claude in a pane](talk_to_claude_in_a_pane.md)
