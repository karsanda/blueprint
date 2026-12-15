---
type: Usecase
title: Arrange my panes
labels: [workspace]
System: Blueprint
Primary Actor: Developer
Supporting Actors: none
status: draft
---

# Arrange my panes

**Goal.** The Developer shapes the window to the task at hand and finds it the same way next time.

---

## Basic Flow

1. System shows the Folder in the default layout. Claude sits over the shell on the left, and Changes fills the right.
2. Developer drags the gap between two panes to resize them.
3. Developer drags a tab onto the middle of another pane to stack it there.
4. Developer drags a tab onto the edge of a pane to split that pane.
5. Developer switches between the tabs in a pane.
6. Developer closes Blueprint.
7. System restores the same layout, and the window's size and place, when the Developer reopens the Folder.

## Alternative Flows

- **A1. Zoom one pane:** At any step, Developer zooms a pane. It fills the window until the Developer zooms out again. A Folder closed while zoomed reopens unzoomed.

- **A2. Use the keyboard:** At steps 2 to 5, Developer uses keys instead of the mouse to move focus, move tabs and switch tabs. Keys the programs in the terminals use still reach them.

- **A3. Float or pop out a pane:** At step 4, Developer floats a pane above the layout, or pops it out into its own window. The pane menu offers Float, Pop out and Dock.

  Developer docks the pane again, or closes its pop-out window. System puts the pane back beside the pane it left. If that pane is gone, System puts it at the right edge.

  System brings back floating panes and pop-out windows when the Folder reopens.

- **A4. Work in a pop-out window:** At A3, Developer works in the pop-out window as in the main window. System takes keys, renaming and closing there too. System asks its close questions in the window where the Developer closed the tab. In the main window, direction keys skip the place a popped-out pane left.

- **A5. The saved layout cannot be used:** At step 7, the saved layout is broken. System shows the default layout instead. A saved layout without the Changes pane keeps its shape and gets the Changes pane back.

- **A6. Add a tab to a pane:** At step 5, Developer adds a tab from the pane's add button. Every pane that holds terminals shows the same add button. It adds a tab of the kind the pane holds: a Claude session or a shell. In a pane that holds both, Developer chooses which.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. Tabs, splits and resizing | Basic Flow steps 1 to 5, A1 | 4 of 4 | 6 |
| 2. Remember the layout | Basic Flow steps 6 and 7, A5 | 4 of 4 | 5 |
| 3. Keys and floating | A2, A3 | 2 of 2 | 6 |
| 4. Work in a pop-out window | A4 | 2 of 2 | 5 |
| 5. One add button | A6 | 1 of 1 | 1 |

### Slice 1: Tabs, splits and resizing

**Covers:** Basic Flow steps 1 to 5, A1.

**Work items:**

- [x] Tiled panes with tabs, in the Blueprint look ([#1](https://github.com/karsanda/blueprint/issues/1))
- [x] Resize by dragging the gap between panes ([#1](https://github.com/karsanda/blueprint/issues/1))
- [x] Drag a tab to stack it or to split a pane ([#1](https://github.com/karsanda/blueprint/issues/1))
- [x] Zoom a pane in and out ([#1](https://github.com/karsanda/blueprint/issues/1))

**Test cases:**

- Given two panes, when the Developer drags the gap, then both panes resize and their content fits.
- Given a tab, when the Developer drops it on the middle of another pane, then it joins that pane's tabs.
- Given a tab, when the Developer drops it on a pane's edge, then that pane splits on that side.
- Given a zoomed pane, when the Developer zooms out, then the previous layout returns.
- Given two tabs in a pane, when the Developer clicks the other tab, then its terminal takes the keyboard.
- Given a Folder opened for the first time, when it shows, then Claude sits over the shell on the left and Changes on the right.

### Slice 2: Remember the layout

**Covers:** Basic Flow steps 6 and 7, A5.

**Work items:**

- [x] Save the layout of each Folder as it changes ([#7](https://github.com/karsanda/blueprint/issues/7))
- [x] Restore the layout when the Folder opens again, and the window's size and place when Blueprint opens ([#7](https://github.com/karsanda/blueprint/issues/7))
- [x] Fall back to the default layout when the saved one is broken ([#7](https://github.com/karsanda/blueprint/issues/7))
- [x] Give a layout saved without the Changes pane its Changes pane back ([#35](https://github.com/karsanda/blueprint/issues/35))

**Test cases:**

- Given a changed layout, when the Developer reopens the Folder, then the layout is the same.
- Given a moved and resized window, when the Developer starts Blueprint again, then the window has the same size and place.
- Given a broken saved layout, when the Developer opens the Folder, then it shows the default layout.
- Given a layout saved without the Changes pane, when the Developer opens the Folder, then the Changes pane is back.
- Given a zoomed pane, when the Developer closes and reopens the Folder, then nothing is zoomed.

### Slice 3: Keys and floating

**Covers:** A2, A3.

**Work items:**

- [x] Move focus, move and switch tabs, open tabs and zoom with keys ([#14](https://github.com/karsanda/blueprint/issues/14))
- [x] Float a pane, or pop it out into its own window ([#14](https://github.com/karsanda/blueprint/issues/14))

**Test cases:**

- Given two panes, when the Developer presses the key for the right, then the right pane takes the keyboard.
- Given a floated pane, when the Developer docks it, then it returns beside the pane it left.
- Given a popped-out pane, when the Developer closes its window, then the pane returns to the layout.
- Given a popped-out pane, when the Developer picks Dock from its pane menu, then the pane returns to the layout.
- Given a floating pane whose neighbour closed, when the Developer docks it, then it docks at the right edge.
- Given a floating pane, when the Developer reopens the Folder, then it floats again.

### Slice 4: Work in a pop-out window

**Covers:** A4.

**Work items:**

- [x] Take keys in a pop-out window, and rename and close its tabs there ([#14](https://github.com/karsanda/blueprint/issues/14))
- [x] Skip a popped-out pane's place when moving the keyboard by direction ([#14](https://github.com/karsanda/blueprint/issues/14))

**Test cases:**

- Given a pop-out window has the keyboard, when the Developer presses the key for a new shell, then the shell opens there.
- Given a busy shell in a pop-out window, when the Developer closes its tab, then the close question shows in that window.
- Given a tab in a pop-out window, when the Developer renames it, then the tab shows the new name.
- Given a popped-out pane, when the Developer moves the keyboard by direction, then it skips the place the pane left.
- Given a pop-out window, when the Developer reopens the Folder, then the window comes back.

### Slice 5: One add button

A shell's add button and a Claude session's looked different, so only one read as "add".

**Covers:** A6.

**Work items:**

- [x] Show one add button for both kinds, and let a pane that holds both choose ([#122](https://github.com/karsanda/blueprint/issues/122))

**Test cases:**

- Given a pane holds a shell and a Claude session, when the Developer clicks its add button, then they choose a Claude session or a shell.

---

## Known gaps

- After the Folder reopens, Dock puts a floating pane at the right edge. System no longer knows the pane it left.

## Resources

- Notes: [Workspace](../../domain/workspace/notes.md)
