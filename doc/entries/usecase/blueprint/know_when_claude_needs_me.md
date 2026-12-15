---
type: Usecase
title: Know when Claude needs me
labels: [claude]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Claude Code, Operating system
status: draft
---

# Know when Claude needs me

**Goal.** The Developer learns at once when a Claude session waits for them, even while looking elsewhere.

---

## Basic Flow

1. Claude Code asks a question or asks permission in a Claude session.
2. System marks the session as Needs you on its tab, its pane and the title bar.
3. System shows a desktop notification when the window is not in front.
4. Developer clicks the notification or the marked tab.
5. System brings the window forward, shows the session's Folder, and focuses the session.
6. Developer answers Claude Code. Clicking into the pane or moving through the choices keeps Needs you until the answer.
7. System marks the session as working.
8. Claude Code finishes its turn, and System marks the session as idle.

## Alternative Flows

- **A1. The window is in front:** At step 3, a Blueprint window is in front. System skips the notification; the marks from step 2 are enough. For a Folder that is hidden, the mark on its sidebar row is the cue.

- **A2. Notifications are turned off:** At step 3, the Operating system blocks notifications, or the Developer turned off Blueprint's notifications in Settings. System shows no notification. The marks from step 2 still show. The Settings choice holds for every Folder, until the Developer turns notifications on again.

- **A3. Several sessions need the Developer:** At step 2, more than one session waits. The title bar lists each one, and each tab shows its own mark. At step 4, the Developer may press the next-session key instead, from any Folder. System goes to the session that has waited longest, as at step 5. Each press goes on to the session that began to wait next, then back to the first. With no session waiting, the key does nothing.

- **A4. The Developer refuses or stops Claude Code:** At step 6 or step 8, the Developer refuses the request or stops Claude Code. Claude Code ends its turn early. System marks the session as idle.

- **A5. Claude asks in plain text:** At step 1, Claude Code ends its turn on a question in plain text. System marks the session as Needs you, as at step 2.

- **A6. Claude Code's settings turn off its hooks:** At step 1, Claude Code's settings keep it from telling System about the session. System says so in the session's pane, naming the setting and its file.

- **A7. Claude Code asks to trust the Folder or to sign in:** At step 1, Claude Code asks the Developer to trust the Folder or to sign in. System marks the session as Needs you, as at step 2. Once the Developer answers, System marks it Idle.

- **A8. The session is in a pop-out window:** At step 2, the pop-out window's title bar shows Needs you too. At step 3, a pop-out window in front counts as the window in front. At step 5, System raises the pop-out window that holds the session.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. Status and notification | Basic Flow, A1, A2, A3, A4 | 5 of 5 | 6 |
| 2. Questions and blocked hooks | A5, A6, A7 | 3 of 3 | 3 |
| 3. Sessions in pop-out windows | A8 | 4 of 4 | 3 |
| 4. Needs you by shape | Basic Flow step 2, A1 | 1 of 1 | 1 |
| 5. Turn notifications off | A2 | 1 of 1 | 2 |
| 6. Go to the next one | A3 | 1 of 1 | 3 |

### Slice 1: Status and notification

**Covers:** Basic Flow, A1, A2, A3, A4.

**Work items:**

- [x] Learn each session's status from Claude Code
- [x] Mark the tab, the pane and the title bar
- [x] Notify through the Operating system when the window is not in front
- [x] Focus the session when the Developer clicks the notification
- [x] Mark the session idle when the Developer refuses or stops Claude Code

**Test cases:**

- Given a working session, when Claude Code asks permission, then its tab, pane and title bar show Needs you.
- Given the window is not in front, when a session needs the Developer, then a desktop notification appears.
- Given a notification, when the Developer clicks it, then the window comes forward with that session focused.
- Given a session that needs the Developer, when the Developer answers, then it shows as working.
- Given a working session, when Claude Code finishes its turn, then it shows as idle.
- Given a session mid-turn, when the Developer refuses or stops Claude Code, then it shows as idle.

### Slice 2: Questions and blocked hooks

**Covers:** A5, A6, A7.

**Work items:**

- [x] Mark Needs you when Claude Code ends its turn on a question ([#16](https://github.com/karsanda/blueprint/issues/16))
- [x] Say in the pane when Claude Code's settings turn off its hooks ([#15](https://github.com/karsanda/blueprint/issues/15))
- [x] Mark Needs you while Claude Code asks to trust the Folder or to sign in ([#16](https://github.com/karsanda/blueprint/issues/16))

**Test cases:**

- Given a working session, when Claude Code ends its turn on a question, then it shows Needs you.
- Given settings that turn off hooks, when a Claude session starts, then its pane names the setting and its file.
- Given a starting session, when Claude Code asks to trust the Folder, then it shows Needs you until the Developer answers.

### Slice 3: Sessions in pop-out windows

**Covers:** A8.

**Work items:**

- [x] Show the same title, Needs you included, on every Blueprint window ([#14](https://github.com/karsanda/blueprint/issues/14))
- [x] Skip the notification while a pop-out window is in front ([#50](https://github.com/karsanda/blueprint/pull/50))
- [x] Raise the pop-out window that holds the session on a notification click ([#14](https://github.com/karsanda/blueprint/issues/14))
- [x] Check the notification click with a real desktop notification ([#44](https://github.com/karsanda/blueprint/issues/44))

**Test cases:**

- Given a session in a pop-out window, when it needs the Developer, then the pop-out's title shows Needs you.
- Given a pop-out window is in front, when a session needs the Developer, then no desktop notification appears.
- Given a session in a pop-out window, when the Developer clicks its notification, then that pop-out window comes forward.

### Slice 4: Needs you by shape

The light on a tab and on a sidebar row tells Needs you from Working by its shape, not by colour alone. A Developer who cannot tell orange from yellow still sees which session waits.

**Covers:** Basic Flow step 2, A1.

**Work items:**

- [x] Draw Needs you as a diamond, on tabs and sidebar rows alike ([#82](https://github.com/karsanda/blueprint/issues/82))

**Test cases:**

- Given a session needs the Developer, when the Developer looks at its light, then its shape differs from Working's.

### Slice 5: Turn notifications off

**Covers:** A2.

**Work items:**

- [x] A Notifications switch in Settings, kept across starts

**Test cases:**

- Given the Developer turned notifications off, when a session needs them while the window is not in front, then no desktop notification appears and the tab shows Needs you.
- Given the Developer turned notifications off, when they start Blueprint again, then notifications are still off.

### Slice 6: Go to the next one

**Covers:** A3.

**Work items:**

- [x] Ctrl+Shift+Y goes to the session that has waited longest, then the next, across Folders, with a row in the Keys list ([#124](https://github.com/karsanda/blueprint/issues/124))

**Test cases:**

- Given sessions in two Folders need the Developer, when they press Ctrl+Shift+Y, then the one that waited longest takes the keyboard, and the next press the other.
- Given a session that needs the Developer is behind a zoomed pane, when they press Ctrl+Shift+Y, then its pane comes back with the keyboard in it.
- Given no session needs the Developer, when they press Ctrl+Shift+Y, then the keyboard stays where it is.

---

## Known gaps

- System reads Claude Code's settings files only. Settings from a device profile or the organization's server are not checked.
- When an MCP server asks the Developer for input, Needs you shows about 6 seconds after the question appears.

## Resources

- Notes: [Claude sessions](../../domain/claude_sessions/notes.md)
- Related: [Talk to Claude in a pane](talk_to_claude_in_a_pane.md), [Work on several Folders](work_on_several_folders.md)
