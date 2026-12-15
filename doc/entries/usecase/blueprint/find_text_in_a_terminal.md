---
type: Usecase
title: Find text in a terminal
labels: [workspace]
System: Blueprint
Primary Actor: Developer
Supporting Actors: none
status: draft
---

# Find text in a terminal

**Goal.** The Developer finds earlier text in a Claude session or a shell without reading back through it.

For example, Claude named a file in a long reply an hour ago. The Developer presses Ctrl+Shift+F, types part of the name and lands on it. A build failed in a shell; they type "error" and step back through each one.

### Description

A long reply or a long build log runs past the screen. Find searches the terminal's earlier output as well as what shows. The Developer usually reads at the end, so the newest match comes first.

---

## Basic Flow

1. Developer presses Ctrl+Shift+F in a Claude session or a shell.
2. System opens a find bar over that terminal, with the keyboard in it.
3. Developer types the text they look for.
4. System marks every match in the terminal and its earlier output.
5. System scrolls to the newest match and says which match it is of how many, such as 12 of 12.
6. Developer presses Enter to go to the match before it, and Shift+Enter to come back.
7. Developer presses Escape.
8. System closes the find bar, clears the marks and gives the keyboard back to the terminal, which stays where the Developer found the text.

## Alternative Flows

- **A1. No match:** At step 4, the terminal holds no such text. System says no matches and scrolls nowhere.

- **A2. The bar is already open:** At step 1, the find bar is open. System puts the keyboard back in it, with the earlier text selected to type over.

- **A3. New output:** At step 6, the program writes more. System marks matches in the new text as well and keeps the count current.

- **A4. macOS:** At step 1, the key is Cmd+F.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. Find in a terminal | Basic Flow, A1, A2, A3, A4 | 3 of 3 | 5 |

### Slice 1: Find in a terminal

**Covers:** Basic Flow, A1, A2, A3, A4.

**Work items:**

- [x] A find bar over a terminal, on Ctrl+Shift+F and on Cmd+F on macOS ([#123](https://github.com/karsanda/blueprint/issues/123))
- [x] Mark every match, go to the newest first, and step with Enter and Shift+Enter ([#123](https://github.com/karsanda/blueprint/issues/123))
- [x] The find key in Keys ([#123](https://github.com/karsanda/blueprint/issues/123))

**Test cases:**

- Given a shell with a long output, when the Developer finds text from far back, then the terminal scrolls to the newest match and the bar counts the matches.
- Given the find bar shows matches, when the Developer presses Enter and then Shift+Enter, then it goes to the match before and back.
- Given the find bar is open, when the Developer presses Escape, then the bar closes and their keys reach the terminal again.
- Given a Claude session, when the Developer presses Ctrl+Shift+F, then the find bar opens over it and Claude Code receives no key.
- Given the find bar is open, when the Developer types text the terminal does not hold, then the bar says no matches.

---

## Terms

- Find bar: the small bar over a terminal where the Developer types the text to find, with the count of matches.

## Resources

- Notes: [Workspace](../../domain/workspace/notes.md), "Find in a terminal"
- Related: [Talk to Claude in a pane](talk_to_claude_in_a_pane.md), [Run commands in a shell pane](run_commands_in_a_shell_pane.md), [Look up the keys](look_up_the_keys.md)
