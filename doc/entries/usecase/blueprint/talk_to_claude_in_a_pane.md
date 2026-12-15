---
type: Usecase
title: Talk to Claude in a pane
labels: [claude]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Claude Code
status: draft
---

# Talk to Claude in a pane

**Goal.** The Developer works with the real Claude Code inside Blueprint, on the open Folder, without a separate terminal.

Everything Claude Code offers works as usual: slash commands, plan mode, permission prompts, MCP servers and skills. Blueprint runs Claude Code with the Developer's own sign-in, so it adds no extra cost. Claude Code gets the Developer's login shell environment, such as their PATH, also when Blueprint starts from the desktop. Web links in the pane open in the Developer's browser.

---

## Basic Flow

1. Developer opens a Folder in Blueprint.
2. System starts a Claude session for the Folder in a pane.
3. Developer types a prompt in the pane.
4. Claude Code works on the Folder and replies in the pane.
5. Developer answers Claude Code's questions and permission prompts in the pane.
6. Developer continues the conversation until the task is done.

## Alternative Flows

- **A1. Claude Code is missing or signed out:** At step 2, System cannot start Claude Code. System shows the reason and how to fix it. Developer fixes it and restarts the session. When the Folder had a conversation, the restart resumes it.

- **A2. The session ends:** At any step, Claude Code exits. System keeps the conversation on screen and offers to restart the session. The restart starts a new conversation.

- **A3. Resume after reopening:** At step 2, the Folder had a Claude session when Blueprint closed. System resumes each Claude tab's conversation instead of starting a new one. After a /clear, System resumes the newer conversation. If System cannot find that conversation, System starts a new one and says so. If the Developer cleared the conversation and sent nothing since, System starts a new one. If another Blueprint, such as a second install, already has the Folder open, that one keeps the conversation. System starts a new one and says why. Once the other Blueprint closes the Folder, the next open resumes the conversation again.

- **A4. The pane changes size:** At any step, Developer resizes the pane or the window. Claude Code redraws to fit the new size. The Claude pane shows its width in columns.

- **A5. No Folder, or not a folder:** At step 1, Developer starts Blueprint without a Folder, or with a path that is not a folder. System shows the start screen with Open Folder, and names a bad path. Developer picks a Folder there, and the flow goes on at step 2.

- **A6. Claude options in Settings:** At step 2, the Developer has set Claude options in Settings, such as a model. System starts Claude Code with them, in every Folder. Sessions that already run keep the options they started with. Settings refuse an option System sets itself, such as resuming a conversation, and say why.

- **A7. Read back earlier replies:** At step 4, Developer scrolls back with a touchpad or mouse wheel. The pane moves as far as a page in the window moves for the same gesture. When Claude Code or another program takes the mouse, the scroll goes to that program.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. A Claude session in the window | Basic Flow, A1, A2, A4 | 4 of 4 | 5 |
| 2. Resume after reopening | A3 | 4 of 4 | 5 |
| 3. Start without a Folder | Basic Flow step 1, A5 | 2 of 2 | 3 |
| 4. Claude options | A6 | 1 of 1 | 2 |
| 5. Scroll back | A7 | 1 of 1 | 2 |

### Slice 1: A Claude session in the window

**Covers:** Basic Flow, A1, A2, A4.

**Work items:**

- [x] Open a Folder from the command line or the folder picker ([#1](https://github.com/karsanda/blueprint/issues/1))
- [x] Run Claude Code in a pane, in the Blueprint look ([#1](https://github.com/karsanda/blueprint/issues/1))
- [x] Explain start failures and how to fix them ([#1](https://github.com/karsanda/blueprint/issues/1))
- [x] Offer a restart when Claude Code exits ([#1](https://github.com/karsanda/blueprint/issues/1))

**Test cases:**

- Given Claude Code is signed in, when the Developer opens a Folder, then a Claude session starts there.
- Given a running session, when the Developer types a prompt, then Claude Code receives exactly that text.
- Given Claude Code is not installed, when the Developer opens a Folder, then System explains how to install it.
- Given a running session, when Claude Code exits, then System keeps its output and offers a restart.
- Given a running session, when the Developer resizes the pane, then Claude Code fills the new size.

### Slice 2: Resume after reopening

**Covers:** A3.

**Work items:**

- [x] Resume each Claude tab's conversation when the Folder reopens ([#12](https://github.com/karsanda/blueprint/issues/12))
- [x] Start new conversations when another Blueprint window has the Folder open ([#29](https://github.com/karsanda/blueprint/issues/29))
- [x] Start a new conversation when the last one was cleared with no prompt since ([#26](https://github.com/karsanda/blueprint/issues/26))
- [x] Resume again once the Blueprint that held the Folder closes it ([#50](https://github.com/karsanda/blueprint/pull/50))

**Test cases:**

- Given a Folder had a Claude session, when the Developer reopens Blueprint on it, then the same conversation continues.
- Given a Folder open in one window, when the Developer opens it in another, then that window starts new conversations and says why.
- Given the Developer cleared a conversation and sent no prompt since, when they reopen Blueprint on the Folder, then a new conversation starts.
- Given another Blueprint held the Folder and closed it, when the Developer opens the Folder, then the conversation continues.
- Given a restarted session, when the Developer reopens the Folder, then the restarted conversation continues.

### Slice 3: Start without a Folder

**Covers:** Basic Flow step 1, A5.

**Work items:**

- [x] Offer the folder picker when no Folder is given, and name a path that is not a folder ([#1](https://github.com/karsanda/blueprint/issues/1))
- [x] Give Claude Code the login shell's environment when Blueprint starts from the desktop ([#46](https://github.com/karsanda/blueprint/pull/46))

**Test cases:**

- Given no Folder on the command line, when Blueprint starts, then the start screen offers Open Folder.
- Given a path that is not a folder, when Blueprint starts with it, then the start screen names that path.
- Given Blueprint starts from the desktop, when a Claude session starts, then Claude Code gets the login shell's environment.

### Slice 4: Claude options

**Covers:** A6.

**Work items:**

- [x] A Claude options field in Settings, passed to each Claude session that starts after it, and kept across starts

**Test cases:**

- Given the Developer set the Claude options to --model opus, when they open a new Claude session, then Claude Code starts with --model opus.
- Given the Developer types --resume as a Claude option, when they save it, then Settings say Blueprint sets that option itself and keep the options as they were.

### Slice 5: Scroll back

**Covers:** A7.

**Work items:**

- [x] A wheel step moves the pane as far as it moves a page, not less than half as far ([#118](https://github.com/karsanda/blueprint/issues/118))

**Test cases:**

- Given a long conversation, when the Developer scrolls back one wheel step, then the pane moves as far as a page would.
- Given a program takes the mouse, when the Developer scrolls, then the program gets the wheel.

---

## Resources

- Notes: [Claude sessions](../../domain/claude_sessions/notes.md)
- Related: [Know when Claude needs me](know_when_claude_needs_me.md), [Run several Claude sessions](run_several_claude_sessions.md)
