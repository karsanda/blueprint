---
type: Usecase
title: Choose the colour theme
labels: [workspace]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Operating system
status: draft
---

# Choose the colour theme

**Goal.** The Developer picks the colours Blueprint draws in, so it suits their eyes, their room and their desktop.

For example, the Developer works in a bright room in the afternoon and finds the blue Blueprint look too dark. They switch to Light. At night they switch to Dark, or let Blueprint follow the desktop.

### Description

Blueprint has three colour themes: Blueprint, the default blue drafting look, Light and Dark. A fourth choice, Match the desktop, uses Light or Dark as the desktop does. The theme covers the whole window: the sidebar, every Folder, popped-out panes, and the terminals' colours. The choice is the Developer's alone, the same for every Folder. Every theme keeps text calm for long reading: it stands out clearly, without glaring, on Linux and on macOS alike.

---

## Basic Flow

1. Developer opens Settings from the window's header.
2. System shows Settings in place of the shown Folder, with the four theme choices and the current one marked.
3. Developer picks a theme.
4. System draws the whole window in that theme at once, terminals and popped-out panes included.
5. Developer closes Settings.
6. System shows the Folder as the Developer left it. Its programs kept running.
7. When Developer starts Blueprint again, System draws it in the chosen theme from the moment the window shows.

## Alternative Flows

- **A1. Match the desktop:** At step 3, Developer picks Match the desktop. System uses Light while the Operating system's appearance is light, and Dark while it is dark. When the Developer changes the desktop's appearance, System follows at once.

- **A2. No Folder is open:** At step 1, the window shows the start screen. System shows Settings in its place, and the start screen again once they close.

- **A3. Leave Settings another way:** At step 5, Developer presses Escape, clicks the Settings button again, or picks or adds a Folder in the sidebar. System closes Settings and shows that Folder.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. Pick a theme | Basic Flow, A1 to 3 | 3 of 3 | 5 |
| 2. Calm text | Basic Flow step 4 | 1 of 1 | 1 |

### Slice 1: Pick a theme

**Covers:** Basic Flow, A1 to 3.

**Work items:**

- [x] Settings, opened from a button in the window's header ([#31](https://github.com/karsanda/blueprint/issues/31))
- [x] Light and Dark themes beside Blueprint, for the window, the panes and the terminals ([#31](https://github.com/karsanda/blueprint/issues/31))
- [x] Match the desktop, and remember the choice ([#31](https://github.com/karsanda/blueprint/issues/31))

**Test cases:**

- Given a Folder shows, when the Developer opens Settings and picks Light, then the panes and the terminals turn Light.
- Given a pane is popped out, when the Developer picks Dark, then the popped-out pane turns Dark too.
- Given the Developer picked Light, when they start Blueprint again, then it opens in Light.
- Given Match the desktop is picked, when the desktop turns dark, then Blueprint turns Dark.
- Given Settings show, when the Developer closes them, then the Folder shows again with its programs running.

### Slice 2: Calm text

**Covers:** Basic Flow step 4.

**Work items:**

- [x] Lower each theme's text contrast for long reading, in the terminals and the panes ([#117](https://github.com/karsanda/blueprint/issues/117))

**Test cases:**

- Given any theme, when the Developer reads a long reply, then its text stands out from the page without glaring.

---

## Terms

- Colour theme: the set of colours Blueprint draws in. Blueprint, Light or Dark.

## Resources

- Notes: [Workspace](../../domain/workspace/notes.md), "Colour themes"
- Issues: [#31](https://github.com/karsanda/blueprint/issues/31), [#117](https://github.com/karsanda/blueprint/issues/117)
- Related: [Work on several Folders](work_on_several_folders.md), [Arrange my panes](arrange_my_panes.md), [Look up the keys](look_up_the_keys.md)
