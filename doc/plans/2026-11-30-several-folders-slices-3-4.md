# Several Folders, Slices 3 and 4 (#32): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- Slice 3: the Developer hides the sidebar to a thin strip and shows it again, and Blueprint remembers which. Keys add a Folder, show the first to ninth open Folder, and hide or show the sidebar.
- Slice 4: the sidebar lists the recent Folders, and a click opens one. A Folder opened from the command line joins the running Blueprint. Starting Blueprint again opens the Folders that were open.

**Architecture:**
- **Main owns the state.** `FolderWindow` keeps whether the sidebar shows and the recent Folders, writes them to `folders.json` with the open Folders and the shown one, and passes them to the shell page in `FoldersState`.
- **Keys.** The Folder page's key table gains the Folder keys. A Folder page and the shell page send the key's action to main, which carries it out.
- **One Blueprint.** `app.requestSingleInstanceLock()`; a second start hands its Folder to the first through `second-instance`, and exits.

**Tech Stack:** Electron 45.4.1, React 19.3.1, TypeScript 7.0.2, Vitest 5.1.1, @playwright/test 1.65.1. No new dependency.

**Spec:**
- [Work on several Folders](../../entries/usecase/blueprint/work_on_several_folders.md), Slices 3 and 4: Alternative Flows 4 to 8.
- [Several Folders notes](../../entries/domain/folders/notes.md), the approved design: "Sidebar", "Keys", "Remembering" and "One Blueprint".

## Global Constraints

- **Sidebar:** 200 px; hidden, a 20 px strip.
  - « at the top of the sidebar hides it, named "Hide the sidebar". ☰ at the top of the strip shows it, named "Show the sidebar".
  - The strip shows the light of the most urgent status among the Folders that do not show, with the same `Light` as a row.
  - After hiding or showing, the shown Folder's page takes the keyboard back.
- **Keys**, Ctrl+Shift with no Alt or Meta, by physical key (`code`), on Linux and macOS alike:
  - `KeyO` adds a Folder; `KeyB` hides or shows the sidebar; `Digit1` to `Digit9` show the first to ninth open Folder. A number with no Folder does nothing.
  - In a Folder page they follow the workspace keys' rules: from any pane or pop-out, never from the rename field, never while the close question or a menu is open. They never reach the terminal's program.
  - The shell page takes them too, unless a dialog or menu is open there.
  - On macOS, the menu gains File › Open Folder… with Cmd+O.
- **Recent Folders:**
  - Closing a Folder puts it first in the list; opening one takes it out. The list keeps 10.
  - The sidebar's RECENT section and the start screen list the ones that still exist, each with its name and parent path, as the open rows.
  - A click opens it as the picker would. One that no longer exists leaves the list.
  - Each row shows × on hover, "Remove <name> from the recent Folders", which takes it out of the list.
  - Main opens or removes only a path that is in the list.
- **`folders.json`**, version 1, gains `open` (paths, in order), `shown` (a path or absent), `recent` (paths) and `sidebar` (boolean). Each write reads the file once and keeps fields it does not know, as today.
  - `open` and `shown` change when a Folder opens, shows or closes, never while the window closes: quitting keeps them.
- **Starting:**
  - With no Folder named, Blueprint opens the saved open Folders that still exist and shows the saved shown one.
  - With a Folder named, it opens those and the named one, and shows the named one.
  - A Folder argument that is not a folder still shows its problem on the start screen when nothing else opens.
- **One Blueprint:**
  - A second start with the same user data hands its arguments and working directory to the first and exits with code 0.
  - The first adds and shows the named Folder, brings the window to the front, and restores it when minimized. With no Folder named, it only comes to the front.
  - `BLUEPRINT_E2E_OWN_INSTANCE=1`, honored only with `BLUEPRINT_E2E=1`, skips the lock, for the tests of two Blueprints on one Folder.
- **Code:** production code has no test-only branches beyond the e2e probe, `e2eLog` and the switch above.
- **Commit messages** follow the repo's style and carry no attribution lines.

## Review Focus

- **Quit keeps the open Folders.** `closeAll` removes every host; none of that may write `open`. Task 4 tests a quit and restart.
- **A restored Folder that was deleted** is skipped, and a recent one that was deleted is not listed and cannot be opened.
- **A path from the shell page.** Opening or removing a recent Folder takes only a listed path.
- **Two Blueprints on one Folder (#29).** The lock tests still run two, through the switch.
- **Keys in a pop-out of the shown Folder** add a Folder and switch, like keys in the main page.

---

### Task 1: Hide the sidebar, and remember it

**Files:**
- Modify: `src/shared/api.ts` (`FoldersState.sidebar`, `BlueprintApi.setSidebar`)
- Modify: `src/preload/index.ts`, `src/main/ipc.ts` (`folders:sidebar`, shell only)
- Modify: `src/main/folders/state.ts` (`sidebar`), its test
- Modify: `src/main/folders/window.ts` (`setSidebar`), its test; `src/main/index.ts`
- Modify: `src/renderer/src/shell/Shell.tsx`, `src/renderer/src/shell/Sidebar.tsx`
- Modify: `tests/e2e/folders.spec.ts`

Test cases (e2e):
- Given the sidebar shows, when the Developer hides it, then the panes take its width and the strip stays.
- Given the sidebar is hidden, when a hidden Folder's session needs the Developer, then the strip marks it.
- Given the sidebar is hidden, when the Developer reopens Blueprint, then the sidebar is still hidden.

### Task 2: The Folder keys

**Files:**
- Modify: `src/shared/api.ts` (`FolderKeyAction`, `BlueprintApi.runFolderKey`)
- Modify: `src/renderer/src/terminal/keys.ts` (`folderKeyAction`), its test
- Modify: `src/renderer/src/workspace/commands.ts` (`installKeys`)
- Modify: `src/renderer/src/shell/Shell.tsx`
- Modify: `src/preload/index.ts`, `src/main/ipc.ts` (`folders:key`, from the shell page or a Folder page)
- Modify: `src/main/folders/window.ts` (`runKey`), its test
- Modify: `src/main/menu.ts`, its test; `src/main/index.ts`
- Modify: `tests/e2e/folders.spec.ts`

Test cases (e2e):
- Given two open Folders, when the Developer presses the key for the second Folder, then the window shows it.
- Ctrl+Shift+B in a terminal hides the sidebar, and the program receives nothing.
- Ctrl+Shift+O opens the folder picker.

### Task 3: Recent Folders

**Files:**
- Modify: `src/shared/api.ts` (`RecentFolder`, `FoldersState.recent`, `openRecent`, `forgetRecent`)
- Modify: `src/preload/index.ts`, `src/main/ipc.ts`
- Modify: `src/main/folders/state.ts` (`recent`, `withRecent`), its test
- Modify: `src/main/folders/window.ts`, its test
- Modify: `src/renderer/src/shell/Sidebar.tsx`, `src/renderer/src/shell/OpenFolder.tsx`, `Shell.tsx`
- Modify: `tests/e2e/folders.spec.ts`

Test cases (e2e):
- Given the Developer closed a Folder, when they pick it from the recent Folders, then it opens with its layout and conversations.
- Given a recent Folder was deleted, when the sidebar lists the recent Folders, then that Folder is not there.

### Task 4: Reopen, and one Blueprint

**Files:**
- Modify: `src/main/folders/state.ts` (`open`, `shown`), its test
- Modify: `src/main/folders/window.ts` (writes `open` and `shown`)
- Modify: `src/main/index.ts` (restore, `requestSingleInstanceLock`, `second-instance`)
- Create: `src/main/folders/start.ts` (`foldersToOpen`), `start.test.ts`
- Modify: `tests/e2e/launch.ts` (`ownInstance`), `tests/e2e/folders.spec.ts`

Test cases (e2e):
- Given two open Folders, when the Developer quits and starts Blueprint again, then both open and the last one shown shows.
- Given Blueprint runs, when the Developer opens a Folder from the command line, then the running window shows it and no second Blueprint starts.

### Task 5: Entries

- Tick Slices 3 and 4 in [Work on several Folders](../../entries/usecase/blueprint/work_on_several_folders.md).
- [Several Folders notes](../../entries/domain/folders/notes.md): recent order and removal as built, "One Blueprint" as built, "Entries to update when building" done.
- [Talk to Claude in a pane](../../entries/usecase/blueprint/talk_to_claude_in_a_pane.md), Alternative Flow 3; [Claude sessions notes](../../entries/domain/claude_sessions/notes.md), "One Blueprint per Folder"; [Release notes](../../entries/domain/release/notes.md), the `blueprint` command.
