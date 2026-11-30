# Choose the colour theme (#31): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** the Developer picks Blueprint, Light, Dark or Match the desktop from Settings, which a button in the window's header opens. The whole window follows at once, terminals and pop-outs included, and Blueprint remembers the choice.

**Spec:** [Choose the colour theme](../../entries/usecase/blueprint/choose_the_colour_theme.md), Slice 1. Detail: [Workspace notes](../../entries/domain/workspace/notes.md), "Colour themes".

## Global Constraints

- Tokens from the prototype's `blueprint-light` and `blueprint-dark` sets; Blueprint's stay as they are.
- A theme change never restarts or redraws a terminal's program.
- `settings.json` keeps fields it does not know, and a newer version is left alone.
- Settings answer only the shell page; every Blueprint page may read the appearance.

## Tasks

1. Main: `appearance.ts` (`AppearanceService`, `settings.json`, `THEME_BACKGROUND`), IPC `appearance:get`, `appearance:set`, `folders:settings`; `FolderWindow` hides the views while Settings show, and recolours backgrounds. Unit tests.
2. Renderer: token sets, `XTERM_THEMES`, `theme/appearance.ts` (store, page and pop-out documents), terminals follow.
3. Shell: the header's Settings button and `Settings.tsx` with a shadcn/ui radio group.
4. E2e tests named after the use case's test cases, plus the start screen.
5. Entries: the use case, its index line and diagram, the Workspace notes.
