---
type: Usecase
title: Look up the keys
labels: [workspace]
System: Blueprint
Primary Actor: Developer
Supporting Actors: none
status: draft
---

# Look up the keys

**Goal.** The Developer finds the key for what they want to do without leaving Blueprint.

For example, the Developer wants a second Claude session but forgets the key. They open Settings, read Ctrl+Shift+N under Keys, close Settings and press it.

### Description

Blueprint acts on keys in its terminals, its panes and its sidebar. Keys in Settings lists each one with what it does, grouped by where it acts. The list is the same for every Folder.

---

## Basic Flow

1. Developer opens Settings from the window's header.
2. System shows Settings, with Keys after the other settings.
3. System lists each key System acts on and what it does, in groups: anywhere, terminals, panes and tabs, Folders, Settings.
4. Developer finds the key they need.
5. Developer closes Settings.
6. System shows the Folder as the Developer left it.
7. Developer presses the key, and System does what Keys said.

## Alternative Flows

- **A1. macOS:** At step 3, System also lists the Cmd keys macOS adds, such as Cmd+C to copy in a terminal.

- **A2. The window is short:** At step 2, Settings are taller than the window. Developer scrolls Settings to reach Keys. The header and the sidebar stay in place.

- **A3. The window is narrow or wide:** At step 2, Settings fit the room beside the sidebar. In a narrow window they shrink, and nothing scrolls sideways. In a wide one, Keys sit beside the other settings, so no scrolling is needed to reach them.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. Keys in Settings | Basic Flow, A1, A2 | 2 of 2 | 2 |
| 2. Settings fit the window | A3 | 1 of 1 | 2 |

### Slice 1: Keys in Settings

**Covers:** Basic Flow, A1, A2.

**Work items:**

- [x] Keys in Settings: every key and what it does, grouped, with the macOS Cmd keys on a Mac
- [x] Settings scroll when they are taller than the window

**Test cases:**

- Given a Folder shows, when the Developer opens Settings, then Keys lists Ctrl+Shift+N as a new Claude session.
- Given the window is short, when the Developer opens Settings, then they can scroll to the last key.

### Slice 2: Settings fit the window

Settings had one width. A narrow window scrolled them sideways, and a wide one left them a narrow column.

**Covers:** A3.

**Work items:**

- [x] Shrink Settings to a narrow window, and put Keys beside the rest in a wide one ([#119](https://github.com/karsanda/blueprint/issues/119))

**Test cases:**

- Given the window is narrow, when the Developer opens Settings, then they fit its width and nothing scrolls sideways.
- Given a wide window, when the Developer opens Settings, then Keys sit beside the colour themes.

---

## Terms

- Keys: the list in Settings of each key Blueprint acts on and what it does.

## Resources

- Notes: [Workspace](../../domain/workspace/notes.md), "Keys in Settings"
- Related: [Do an action by its name](do_an_action_by_its_name.md), whose palette shows the same keys, [Choose the colour theme](choose_the_colour_theme.md), [Arrange my panes](arrange_my_panes.md), [Work on several Folders](work_on_several_folders.md)
