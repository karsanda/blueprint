# One lifecycle module per tab in the page (#91): Implementation Plan

**Goal:** a terminal tab's program lifecycle and state live in one module, `TabLifecycle` in `src/renderer/src/terminal/lifecycle.ts`, apart from its terminal view.

**Settled:**
- `TabLifecycle` has `attach(view)`, which starts the program the first time, plus `restart()`, `signal(signal)`, `typed()`, `checkScreen()`, `dismiss(line)`, `busy()`, `focus()` and `close()`. It takes main's calls as a parameter, `TabBridge`, and drives the view through `TabView`: fit, size, a new line, the screen's lines, focus and dispose.
- One store, `useTabs`, holds each tab's `{ terminal, claude }`. It replaces `useTerminalStatus` and `useClaudeStatus`, and only lifecycles write it. The Claude status is set only while the program runs, so a signal before the start lands, or after the exit, is ignored by the lifecycle.
- `lifecycleOf(tabId, kind, resume)` and `findLifecycle(tabId)` keep one lifecycle per tab, outside React. `getSession(life)` makes the tab's view from it.
- `TerminalSession` keeps only the view: xterm, fit, WebGL, focus, and telling the lifecycle about keys and screen output.
- `closeTab` removes the pane and closes the lifecycle. `busyReason` becomes `busy()`; `closeFolder.ts` imports it statically, and `sessions.test.ts` needs no mocks.

## Global Constraints

- No behaviour changes: every existing e2e test passes unchanged.
- Both earlier lifecycle fixes hold: a tab closed while it starts keeps nothing (b4631a3), and the conversation stays until a start succeeds (1db5af0).

## Tasks

1. Vitest tests for `TabLifecycle` with a fake `TabBridge` and a fake `TabView`, no xterm: starting once, the resize after a start, failures and notices, resume until success, close while starting, signals before the start and after the exit, the screen check, and `busy` for each state.
2. `lifecycle.ts`; `session.ts` cut down to the view.
3. The panel, the notice, the status light, the title, the Folder status, notifications, `closeTab`, the close dialog and the Folder close use `useTabs` and the lifecycle; `terminal/status.ts` and `status/store.ts` go.
4. Notes: the Claude sessions notes say where a tab's lifecycle lives.
