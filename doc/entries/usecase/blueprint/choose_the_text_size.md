---
type: Usecase
title: Choose the text size
labels: [workspace]
System: Blueprint
Primary Actor: Developer
Supporting Actors: none
status: draft
---

# Choose the text size

**Goal.** The Developer reads Blueprint at a size that suits their eyes and their screen.

For example, the Developer works on a laptop in the morning and finds the text too big beside their other apps. They pick Smaller. On a large monitor in the afternoon, they pick Larger.

### Description

Blueprint has four text sizes: Smaller, Default, Larger and Largest. The size covers the whole window: the sidebar, Settings, every Folder's panes and terminals, and popped-out panes. The choice is the Developer's alone, the same for every Folder.

---

## Basic Flow

1. Developer opens Settings from the window's header.
2. System shows the four text sizes, with the current one marked.
3. Developer picks a size.
4. System draws the whole window at that size at once.
5. System fits each terminal to its pane again, so each program redraws to its new size.
6. Developer closes Settings, and System shows the Folder as the Developer left it.
7. When Developer starts Blueprint again, System draws it at the chosen size.

## Alternative Flows

- **A1. A pane is popped out:** At step 4, System draws each pop-out window at the new size too.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. Pick a text size | Basic Flow, A1 | 2 of 2 | 2 |

### Slice 1: Pick a text size

**Covers:** Basic Flow, A1.

**Work items:**

- [x] Four text sizes in Settings, for the window, the Folders and the pop-out windows
- [x] Keep the size across starts

**Test cases:**

- Given a Folder shows, when the Developer picks Larger text, then the terminals draw larger and fit fewer columns.
- Given the Developer picked Larger text, when they start Blueprint again, then it opens with Larger text.

---

## Terms

- Text size: how large Blueprint draws its text, terminals included. Smaller, Default, Larger or Largest.

## Resources

- Notes: [Workspace](../../domain/workspace/notes.md), "Text size"
- Related: [Choose the colour theme](choose_the_colour_theme.md)
