---
type: Usecase
title: Run several Claude sessions
labels: [claude]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Claude Code
Includes: Talk to Claude in a pane
status: draft
---

# Run several Claude sessions

**Goal.** The Developer runs more than one Claude session on the Folder at once and can tell their work apart.

---

## Basic Flow

1. Developer starts another Claude session.
2. System opens it in a new tab, named with the next number, like Claude 2. System never reuses a closed session's number.
3. Developer gives each session its own task, as in [Talk to Claude in a pane](talk_to_claude_in_a_pane.md).
4. Each session works on its own and shows its own status.
5. System tags each Change with the session that made it.
6. Developer reviews and answers each session in turn. The Changes pane follows the session the Developer focused last.

## Alternative Flows

- **A1. Two sessions change the same file:** At step 5, two sessions changed the same file. System shows an overlap warning on both tabs.

- **A2. Rename a session:** At any step, Developer renames a session's tab, such as "api retries". System uses the new name everywhere, the window title included. Escape or an empty name keeps the old name. System keeps the name when the Folder reopens.

- **A3. Close a session:** At any step, Developer closes a session's tab. System asks to confirm first while the session works or needs the Developer. An idle session closes at once. The last Claude tab has no close action.

  System ends the session and puts the keyboard in the tab that takes its place. System withdraws its notification and its Needs you mark. If the Changes pane followed it, the pane follows another session. Its Changes keep its name.

- **A4. Clear an overlap warning:** At A1, the Developer clears the overlap warning on either tab. System removes it from both tabs. It shows again once either session changes a file both changed.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. Sessions side by side | Basic Flow, A1, A3 | 4 of 4 | 6 |
| 2. Session names | A2 | 1 of 1 | 4 |
| 3. Clear an overlap warning | A4 | 1 of 1 | 1 |
| 4. Close a session cleanly | Basic Flow step 2, A3 | 3 of 3 | 6 |

### Slice 1: Sessions side by side

**Covers:** Basic Flow, A1, A3.

**Work items:**

- [x] Start another Claude session in a new tab ([#9](https://github.com/karsanda/blueprint/issues/9))
- [x] Tag each Change with the session that made it ([#9](https://github.com/karsanda/blueprint/issues/9))
- [x] Warn when two sessions change the same file ([#9](https://github.com/karsanda/blueprint/issues/9))
- [x] Confirm before closing a working session ([#9](https://github.com/karsanda/blueprint/issues/9))

**Test cases:**

- Given one session, when the Developer starts another, then it opens as Claude 2 in a new tab.
- Given two sessions, when each edits a different file, then each file is tagged with its own session.
- Given two sessions, when both edit the same file, then both tabs show an overlap warning.
- Given a working session, when the Developer closes its tab, then System asks to confirm.
- Given an idle session, when the Developer closes its tab, then it closes without a question.
- Given two sessions, when the Developer focuses the other one, then the Changes pane follows it.

### Slice 2: Session names

**Covers:** A2.

**Work items:**

- [x] Rename a session's tab, and use the new name everywhere ([#9](https://github.com/karsanda/blueprint/issues/9))

**Test cases:**

- Given a renamed session, when it edits a file, then the Change shows the new name.
- Given a renamed session, when it needs the Developer, then the window title shows the new name.
- Given the Developer edits a session's name, when they press Escape or leave it empty, then the old name stays.
- Given a renamed session, when the Developer reopens the Folder, then the session keeps its name.

### Slice 3: Clear an overlap warning

**Covers:** A4.

**Work items:**

- [x] Let the Developer clear an overlap warning ([#24](https://github.com/karsanda/blueprint/issues/24))

**Test cases:**

- Given two tabs show an overlap warning, when the Developer clears it on one, then it goes from both until they change the same file again.

### Slice 4: Close a session cleanly

**Covers:** Basic Flow step 2, A3.

**Work items:**

- [x] Keep the last Claude tab open, and never reuse a closed session's number ([#9](https://github.com/karsanda/blueprint/issues/9))
- [x] Hand the keyboard and the Changes pane to another tab when a session closes ([#9](https://github.com/karsanda/blueprint/issues/9))
- [x] Withdraw a closed session's notification and Needs you mark ([#9](https://github.com/karsanda/blueprint/issues/9))

**Test cases:**

- Given one Claude tab and no close action, when the Developer starts a second, then both tabs can close.
- Given Claude 2 closed, when the Developer starts another session, then it opens as Claude 3.
- Given a session needs the Developer, when the Developer closes it, then its notification and the title's Needs you go.
- Given the Changes pane follows a session, when the Developer closes that session, then the pane follows another.
- Given a closed session made Changes, when the Developer chooses This session, then they keep its name.
- Given two tabs in a pane, when the Developer closes one, then the keyboard goes to the tab that takes its place.

---

## Known gaps

- All sessions share one Folder. To keep a second session apart, the Developer opens Blueprint on a second working copy that Git makes. [Give a session its own working copy](give_a_session_its_own_working_copy.md) would do it in one window, and is retired.
- While Claude Code runs a command or another program's tool for one session, another session's changes count as the first's.

## Resources

- Notes: [Claude sessions](../../domain/claude_sessions/notes.md)
- Related: [Review what Claude changed](review_what_claude_changed.md), [Know when Claude needs me](know_when_claude_needs_me.md)
