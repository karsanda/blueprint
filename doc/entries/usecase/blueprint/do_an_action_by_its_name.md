---
type: Usecase
title: Do an action by its name
labels: [workspace]
System: Blueprint
Primary Actor: Developer
Supporting Actors: none
status: draft
---

# Do an action by its name

**Goal.** The Developer does what they want by typing its name, without knowing its key or where its button is.

For example, a new Developer wants a second shell. They press Ctrl+Shift+P, type "shell" and press Enter. The palette showed Ctrl+Shift+T beside New shell, so next time they press that.

### Description

Blueprint's actions live in keys, header buttons, pane menus and Settings. The palette gathers them in one list, each with its key when it has one. The list and Keys in Settings come from the same place, so an action with a key shows in both.

---

## Basic Flow

1. Developer presses Ctrl+Shift+P.
2. System opens the palette over the window the keyboard is in: a search field over a list of actions.
3. System shows each action's key beside it, when it has one.
4. Developer types part of an action's name.
5. System narrows the list to the actions whose names hold every word typed.
6. Developer picks an action, with the arrow keys and Enter, or with a click.
7. System closes the palette, gives the keyboard back where it was, and does the action.

## Alternative Flows

- **A1. Close without acting:** At step 4 or 6, Developer presses Escape. System closes the palette and gives the keyboard back where it was.

- **A2. No action matches:** At step 5, no action's name holds the words. System says so.

- **A3. No Folder shows:** At step 2, the start screen or Settings show. System lists only the actions that need no Folder, such as adding a Folder or choosing the theme.

- **A4. A pop-out window:** At step 2, the keyboard is in a pop-out window. System opens the palette there, and a new tab opens in the pop-out's pane.

- **A5. macOS:** At step 1, the key is Cmd+Shift+P.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. The palette | Basic Flow, A1, A2, A3, A4, A5 | 3 of 3 | 6 |

### Slice 1: The palette

**Covers:** Basic Flow, A1, A2, A3, A4, A5.

**Work items:**

- [x] A palette on Ctrl+Shift+P, and on Cmd+Shift+P on macOS, in a Folder, a pop-out, the start screen and Settings ([#125](https://github.com/karsanda/blueprint/issues/125))
- [x] Its actions: new Claude session, new shell, zoom, find, next session that needs you, add, show and hide Folders, Settings, theme and text size, each with its key ([#125](https://github.com/karsanda/blueprint/issues/125))
- [x] One list of actions for the palette and for Keys in Settings ([#125](https://github.com/karsanda/blueprint/issues/125))

**Test cases:**

- Given a Folder shows, when the Developer picks New shell from the palette, then a new shell opens in the pane they were in.
- Given a Folder shows, when the Developer opens the palette, then New shell shows its key, Ctrl+Shift+T.
- Given the palette is open, when the Developer picks Dark, then Blueprint turns Dark.
- Given the palette is open, when the Developer presses Escape, then it closes and their keys reach the terminal again.
- Given the palette is open, when the Developer types words no action holds, then it says no action matches.
- Given the start screen shows, when the Developer opens the palette, then it lists only actions that need no Folder.

---

## Terms

- Palette: the search field and list of actions that Ctrl+Shift+P opens.

## Resources

- Notes: [Workspace](../../domain/workspace/notes.md), "The palette"
- Related: [Look up the keys](look_up_the_keys.md), [Arrange my panes](arrange_my_panes.md), [Work on several Folders](work_on_several_folders.md), [Choose the colour theme](choose_the_colour_theme.md), [Choose the text size](choose_the_text_size.md)
