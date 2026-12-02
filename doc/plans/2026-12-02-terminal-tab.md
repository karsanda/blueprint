# What a terminal tab is, in one module (#93): Implementation Plan

**Goal:** a terminal tab's id, number, title, panel and parameters are defined once, in `src/renderer/src/terminal/tab.ts`. Opening a tab, the default layout, restoring a layout and saving a conversation all use it.

**Settled:**
- `tab.ts` is pure: `tabKind`, `isClaudeTab` and `isShellTab` parse an id. `terminalPanel(kind, n)` makes a tab's panel spec. `isTerminalPanel` checks a restored panel. `conversationParams` writes a conversation. `TerminalParams` is the panels' parameter type. `TabNumbers` numbers new tabs and never reissues a closed tab's number.
- The first tab of a kind is called by its kind alone ("Claude"), and later ones by number ("Claude 2"), as before. `nextTab` titled a first tab "Claude 1", but nothing reaches that: the last tab of each kind never closes.
- `sessions.ts` keeps opening and closing tabs on the dock, with one `TabNumbers` for the run. `defaultLayout.ts`, `persist.ts`, `conversation.ts` and `TerminalPanel.tsx` use `tab.ts`. `sessions.test.ts` moves into `tab.test.ts`.

## Global Constraints

- No behaviour changes: every existing e2e test passes unchanged.

## Tasks

1. `tab.test.ts`: numbering, parsing, panel specs, and a check that every panel a new tab makes passes the restore check, with and without a conversation.
2. `tab.ts`; its callers use it.
