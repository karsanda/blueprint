---
type: Note
title: Workspace
description: How Blueprint lays out panes and tabs, and remembers them
---

Code-level detail for [Arrange my panes](../../usecase/blueprint/arrange_my_panes.md) and [Run commands in a shell pane](../../usecase/blueprint/run_commands_in_a_shell_pane.md).

- Layout: dockview (React). Panes are dockview groups, tabs are dockview panels. dockview handles drop zones, splits, resize handles, floating groups and pop-out windows.
- Default layout: Claude top left, Shell below it, and Changes on the right at full height, half the window wide. The Changes pane is described in [Review](../review/notes.md). Changes goes in first, to the right of Claude, so Shell then splits only Claude's pane.
- Terminal tabs stay mounted when hidden (dockview `renderer: 'always'`). Only visible terminals keep a WebGL renderer, because Chromium allows about 16 WebGL contexts per renderer process, and the oldest lose theirs past that ([#25](https://github.com/karsanda/blueprint/issues/25)). A terminal drops its WebGL renderer when dockview hides its panel, and draws with xterm's DOM renderer meanwhile. It loads WebGL again when the panel shows, and a tab that opens hidden loads none until then. Without WebGL2 it stops trying; after a lost context it tries again the next time it shows.
- Blueprint has no app menu on Ubuntu: Electron's default one would take Ctrl+W, Ctrl+R and Ctrl+V from the terminals. macOS gets a small standard menu, for Cmd+C, Cmd+V and Cmd+Q (see [Release](../release/notes.md)).
- Copy is Ctrl+Shift+C, handled by Blueprint. Paste is Chromium's own Ctrl+Shift+V and Shift+Insert: xterm receives them as a paste event and adds bracketed-paste marks. Handling paste in Blueprint as well would paste twice.
- Ligatures: the add-on cannot read the bundled Cascadia file from a sandboxed window, so it uses its built-in list of common ligatures (`=>`, `!=`, `===`, `->`, `<=` …). Blueprint denies all browser permission requests.
- dockview quirks: it sets an inline `outline: none` on each pane, so pane outlines need `!important`; its containers clip anything outside a pane, so pane views get 4px padding for the outer rule; it hides panes behind a zoomed one by giving their view no size along its parent's axis: no width in a row, no height in a column. A terminal in a pane with no size is never fitted: fitting would squeeze its program to 2 columns.
- Claude tabs and shell tabs can close, never the last of their kind, and closing ends the tab's program (see [Claude sessions](../claude_sessions/notes.md) and Several shells below). Changes keeps dockview's `hideClose`, which also stops middle-click.
- The window only shows Blueprint: navigation is refused and `window.open` is denied. Web links, such as OSC 8 links in terminal output, open in the Developer's browser.
- Tests: Playwright's `dragTo` starts a native drag session, which hangs a visible Electron window on Wayland. The drag tests dispatch dockview's HTML5 drag events instead.
- Remembering the layout:
  - One file per Folder: `<user data>/layouts/<first 16 hex digits of sha256(Folder path)>.json`, holding the dockview JSON. The window's bounds are not in it: they live in `<user data>/folders.json`, see [Several Folders](../folders/notes.md). It is written whole to a temporary file, then renamed over the old one. Only the Blueprint that holds the Folder writes it (see [Claude sessions](../claude_sessions/notes.md), One Blueprint per Folder).
  - The renderer sends `api.toJSON()` 500 ms after the last layout change. A save still waiting when the window closes is sent at once. dockview leaves a zoom before it serialises, so the sizes it saves are the unzoomed ones and the zoom is recorded apart; changes made while zoomed are saved too. On open the renderer leaves a zoom that comes back, so a Folder closed while zoomed reopens with the layout it had before the zoom, and nothing zoomed.
  - The main process saves the window's normal bounds in `folders.json` and whether it is maximized, 500 ms after a move or resize and again on close.
  - On open, the renderer loads the saved JSON with `api.fromJSON`. A file that is missing or broken, holds no Claude tab, or holds a panel that is not Changes, a Claude tab (`claude-<n>`) or a shell tab (`shell-<n>`), gives the default layout. Difference is accepted too, only to be turned into Changes (below). Claude and shell tabs under any number are kept: the first ones may have closed. A saved layout missing Changes or every shell tab, such as one saved before the review panes existed, gets that pane added beside its first Claude tab, where the default layout puts it. A missing shell comes back as `shell-1`. Panels keep `renderer: 'always'` through the JSON, so terminals stay mounted.
  - A layout saved before [#35](https://github.com/karsanda/blueprint/issues/35) holds Changes and Difference apart. On open, the Changes pane takes Difference's place: the same pane, the same place among its tabs, the active tab there when Difference was. When Difference was floating or popped out, Changes is too. The old Changes tab closes, and its pane closes with it when it held nothing else. The list sizes start at their defaults. A layout with Difference and no Changes gets Changes in Difference's place the same way. The conversion rewrites the saved JSON before `fromJSON`, since pop-out windows come back only after it returns.
  - The converted layout saves as usual, still `version` 1. A v0.1.2 Blueprint opening it finds no Difference, and adds one beside the first Claude tab. The next open in this Blueprint converts it again, so Changes moves to that place. Nobody is expected to switch back and forth.
  - The window opens at its saved bounds when at least 100 by 100 pixels of them fall on a display's work area; otherwise at the default size. On Wayland no app can set its window's place, so only the size and the maximized state come back there. Saved bounds bigger than the display are cut to its work area and moved inside it. A file written by a newer Blueprint (a `version` above 1) is never overwritten.
  - Every shell tab starts a fresh shell in the Folder, under its saved name; its output and programs do not come back. Each Claude tab resumes the conversation saved with it (see [Claude sessions](../claude_sessions/notes.md), "Resume after reopening").
- Shells: the Developer's `$SHELL` in a pseudo-terminal, started in the Folder.
- Several shells, detail for [Run commands in a shell pane](../../usecase/blueprint/run_commands_in_a_shell_pane.md), Slice 2:
  - Starting: every group that holds a shell tab gets a header action named "New shell", with Lucide's `SquareTerminal` icon. A group that holds both kinds shows it beside Claude's `+`, before zoom. It adds a tab `shell-<n>` titled `Shell <n>` to that group, active, with the keyboard in it. `n` follows the Claude rule: one past the highest open shell number and every shell number used earlier in the run. The first, `shell-1`, is titled `Shell`.
  - Renaming: double-click a shell tab's title, as for a Claude tab. The name is the dockview panel title, so the layout file saves it.
  - Closing: shell tabs get a close action (button and middle-click), except the last open shell tab. First the renderer asks main what the shell's terminal runs in its foreground:
    - Main reads the terminal's foreground process group, field 8 (`tpgid`) of `/proc/<shell pid>/stat`.
    - When that is the shell's own pid, the shell sits at its prompt, and the tab closes at once.
    - Otherwise Blueprint asks first, in its close dialog: "Close Shell 2?", "It is still running <program>.", with "Keep it" and "Close shell". The program's name is `/proc/<tpgid>/comm`.
    - The group's leader is the first command of a pipeline. It may end while the rest still runs, as in `cat log | less`, and then its `/proc` entry is gone. The program is then the first process left in that group and in the shell's session, from each `/proc/<pid>/stat`. When none is left, the job has ended.
    - A shell that exited, or whose `/proc/<pid>/stat` cannot be read, closes at once.
    - Closing ends the tab's terminal, which hangs up the programs in it.
  - Why the foreground process group and not the program's name: the shell's own name cannot be compared reliably. A `#!/usr/bin/env node` script reads as `node`, and a login shell as `-zsh`. Checked in a pseudo-terminal with `/bin/sh`, bash and zsh: `tpgid` is the shell's pid at the prompt, and `sleep`'s while `sleep 5` runs.
  - Restored layouts accept `shell-<n>` tabs (terminal, kind `shell`). See Remembering the layout.
  - On macOS the check lists processes with `ps` instead of reading `/proc` (see [Release](../release/notes.md)).
  - Known gaps: a job sent to the background with `&` does not count as running, and closing ends it with the shell. A program a shell's key binding starts, such as fzf from zsh's Alt+c, runs in the shell's own process group, so it does not count as running either.
  - Checked in the real app: the built app with the Developer's zsh and its usual prompt, in a scratch Folder, on 2026-11-22.
    - New shell opened Shell 2 as the active tab, and `pwd` in it printed the Folder.
    - `vim` (an alias for nvim) in Shell 2 made closing it ask: "Close Shell 2?", "It is still running nvim." After Close shell, both nvim processes were gone.
    - Shell 3, at its prompt, closed at once with no dialog.
    - Shell 4, renamed "dev server", came back under that name after reopening, as a fresh shell without its old output.
- Keys, floating and pop-out: see the section below.

## Keys, floating and pop-out

Detail for [Arrange my panes](../../usecase/blueprint/arrange_my_panes.md), Slice 3. Changes and Difference were two panes here; after the MVP they became one Changes pane ([#35](https://github.com/karsanda/blueprint/issues/35)).

Blueprint offers no preset layouts. The Developer arranges the panes by hand, and Blueprint remembers them per Folder. A Layout menu with four presets (Ctrl+Shift+1 to 4) shipped in v0.1.0 and was removed in [#48](https://github.com/karsanda/blueprint/issues/48).

### Keys

Blueprint takes Ctrl+Shift keys, as terminal emulators do; it already takes Ctrl+Shift+C and V. A program in a terminal cannot tell Ctrl+Shift+H from Ctrl+H, so nothing a program could use is lost. That holds for letters, digits, Tab and Enter, but not for arrows: a program sees Ctrl+Shift+← apart from Ctrl+←, and some use it to select a word, so Blueprint leaves arrows alone. Moving a tab adds Alt to the focus keys; a program sees that as Ctrl+Alt+letter, which shells and nvim rarely bind. Alt keys alone stay with the programs: Alt c, h, l, z and Enter are common shell and fzf bindings.

| Action | Key |
| --- | --- |
| Focus the pane to the left / below / above / right | Ctrl+Shift+H / J / K / L |
| Move the active tab to the pane in that direction | Ctrl+Shift+Alt+H / J / K / L |
| Next / previous tab in the pane, wrapping | Ctrl+Tab / Ctrl+Shift+Tab |
| New shell / new Claude session | Ctrl+Shift+T / Ctrl+Shift+N |
| Zoom the pane in and out | Ctrl+Shift+Z |
| Add a Folder / hide or show the sidebar / show the first to ninth open Folder | Ctrl+Shift+O / Ctrl+Shift+B / Ctrl+Shift+1 to 9, see [Several Folders](../folders/notes.md) |

- One key table, in `src/renderer/src/terminal/keys.ts` beside copy and paste, maps a key to an action. A capture-phase `keydown` listener on the main window, and on each pop-out window as it opens, consults it, whichever element has the keyboard, terminals included. It stops a handled key there, so the key never reaches the terminal or its program. Keys pressed while an input method is composing, and keys typed in the rename field, are left alone.
- No workspace key acts while the close question or a menu is open in any Blueprint window: a key behind them would change the layout under the Developer's eyes. Both are mounted only while open, so the listener looks for an element with `role="dialog"` or `role="menu"`.
- A pop-out window's listener is removed when the window closes. dockview reports the removal by the pop-out group's id: by then its `window` is already null.
- Keys match on `KeyboardEvent.code` (`KeyH`, `KeyZ`, `Tab`) with the modifiers held exactly, so a keyboard layout or Shift changing the character does not matter. Ctrl+Shift+H focuses only with Alt up; with Alt down it moves the tab.
- Direction is by where the panes sit on screen: the nearest pane whose centre lies that way, as dockview's `adjacentGroupInDirection` finds it. Blueprint does the search itself so it can skip panes with no size: dockview keeps a popped-out pane's place in the grid as a hidden pane, which must never take a tab or the keyboard. From the Changes pane of the default layout, "left" reaches Claude or Shell, whichever centre lies nearer.
- A key acts from the pane whose terminal has the keyboard, and else from dockview's active pane: dockview does not always make a pane active before the next key once its terminal takes the keyboard. At the window's edge the key does nothing. Direction keys move among the main window's docked panes. A floating pane or a pop-out window takes the other keys for its own panes.
- A moved tab becomes the active tab of the pane it joins and keeps the keyboard. Moving the last tab out of a pane closes that pane, as dragging does.
- Ctrl+Shift+T opens the shell in the pane with the keyboard when that pane holds a shell, else in the first pane that does. Ctrl+Shift+N works the same way for Claude.

### Floating and pop-out

- Each pane's header gets a `⋯` menu before zoom, offering:
  - Float, for a docked pane;
  - Pop out, for a docked or floating pane;
  - Dock, for a floating pane or a popped-out one.

  dockview also floats a tab dragged with Shift held.
- Float: a dockview floating group, above the layout and kept inside the window.
- Dock, for a floating pane: dockview forgets where a floating pane came from, so Blueprint remembers it while it runs. When a pane floats, Blueprint notes the pane beside it and the side it was on. Dock puts it back there while that pane is still open, and otherwise as a new column at the right edge. After a reopen there is no record, so Dock uses the right edge.
- Dock, for a popped-out pane, does what closing its window does.
- Pop out: a dockview pop-out group in a window of its own. dockview refuses a pop-out URL on `file:`, so:
  - Blueprint serves its renderer from `blueprint://app/`, a privileged standard and secure scheme answered with `protocol.handle`, serving only files under the built renderer folder;
  - the pop-out page is `blueprint://app/popout.html`, an empty page;
  - the main window's open handler allows only that URL, and pop-out windows refuse navigation and new windows as the main window does, except the first load of their own page, which is itself a navigation;
  - the pop-out page carries the same content security policy as the main page, so it runs no script of its own;
  - a pop-out page gets no `window.blueprint` of its own: checked in the built app, the preload does not run in a window the renderer opens. Its only way to the API was `window.opener`, the main window, so the renderer cuts that link (`opener = null`) as each pop-out opens. dockview never uses it;
  - dev runs keep the dev server's URL.
- Closing a pop-out window puts its pane back where dockview keeps its place: the spot it left in the main window's grid, or floating again if it was floating when it popped out. When that spot is gone, dockview puts it at the grid's edge. Pop-out windows come back when the Folder reopens, as dockview restores them; on Wayland only their size comes back.
- Every Blueprint window shows the same title, so "Needs you" shows on a pop-out too. A notification click for a session in a pop-out raises that window.
- Any Blueprint window in front counts as Blueprint being focused: no Needs-you notification shows while the Developer works in a pop-out, and a pop-out coming to the front refreshes the review as the main window does.
- The pane menu, the overlap mark's menu and the close question open in the window that holds the pane or tab (their portal's container is that window's `body`). The menus and the close question sit above floating panes, which dockview puts at z-index 997.
- A layout with floating or pop-out groups restores like any other. Its panels count toward the checks in Remembering the layout.
- A pop-out window shares the renderer process with the main window, so the limit of about 16 WebGL contexts is shared too.
- Every terminal is opened against the main window, even one first shown in a pop-out (it opens in a hidden element of the main window, then moves). xterm draws and parses with the window it was opened in, and asks for a new frame only when none is waiting. A frame asked of a pop-out window that then closes never comes, so a terminal tied to that window would never draw again. The main window lasts as long as Blueprint.
- Code that reads the focus or asks for a frame uses the window of the element it acts on: a pop-out has its own `document`. The rename field in a pop-out keeps the keyboard because of this.
- Known gap: while the main window is minimized its frames may pause, and with them the drawing of terminals in pop-out windows. Not checked: the test display never hides a minimized window.
- Checked in the real app on 2026-11-22: the built app with the Developer's zsh, LazyVim and fzf, and the test Claude, in a scratch Folder.
  - From Claude, Ctrl+Shift+L, H, J, K and H went to Difference, Claude, Shell, Claude and Changes. Ctrl+Shift+Alt+K moved Shell into the Claude pane.
  - In zsh, Ctrl+← still moved back a word: `echo one two`, then Ctrl+←, X and Enter printed `one Xtwo`. Alt+c still opened fzf's cd widget.
  - Float, then Dock, put Difference back to the right of Claude.
  - In a popped-out Shell pane, nvim drew, took keys and redrew when the window shrank from 134×20 to 120×29. Closing the window put the pane back in the main window with nvim still running.
- Checked in a throwaway spike on 2026-11-22, in the built app with the test shell and test Claude, with the renderer on `blueprint://`:
  - a Shell pane and a Claude pane each popped out, in the Blueprint look and still on WebGL;
  - typing, output, resizing the window, Ctrl+Shift+C and V, and the status light worked there;
  - closing the pop-out window docked the pane back in the main window, still working;
  - the layout saved the pop-outs, and reopening brought the pop-out window back;
  - a `keydown` listener on the main window did not hear keys typed in a pop-out.
- Look: the Blueprint tokens (Default, Light, Dark) feed Tailwind, shadcn/ui on Base UI, dockview's theme and the xterm.js palette. Window chrome in Overpass, pane text in Cascadia Code with ligatures, icons from Lucide.
- Colour themes, detail for [Choose the colour theme](../../usecase/blueprint/choose_the_colour_theme.md) ([#31](https://github.com/karsanda/blueprint/issues/31)), decided on 2026-12-01 while the Developer was away, so open to change:
  - Three themes: Blueprint (the default), Light and Dark, with the prototype's `blueprint-light` and `blueprint-dark` tokens. A fourth choice, Match the desktop (`system`), draws Light or Dark as the desktop's appearance is, through Electron's `nativeTheme`. A Riso look in the prototype stays out.
  - Each set is a block of CSS variables in `tokens.css`, `:root[data-theme='light']` and `:root[data-theme='dark']`. Every page, the shell page and each Folder's, sets `data-theme` on its `<html>`; each Folder's page sets it on its pop-out windows too, since dockview copies a page's styles into a pop-out but not that attribute. Light adds `--bp-on-wait`, white on its darker orange, for Needs you's label.
  - Terminals take the theme's palette from `XTERM_THEMES` in `theme/xterm.ts`, and change it in place (`term.options.theme`): no program redraws. Light gets darker ANSI colours that read on its paper.
  - Matte, changed on 2026-12-12 at the Developer's ask: Light had glared, a near-white sheet with saturated blue lines. Each theme's surfaces and lines are now low in saturation, Light's sheet a matte grey (`#eceeed`) with slate ink, so the agent yellow stands out. The active pane's yellow outline is 2px and its tab's underline 3px, so the keyboard's pane is plain at a glance.
  - Calm text, changed on 2026-12-15 at the Developer's ask (#117): long replies tired the eyes on macOS, though not on Linux. A Mac's brighter screen and heavier text make high contrast glare. Body text was 11 to 14 times as bright as its background, and Dark's bright white 18.6. Now the terminal's foreground and the panes' `--bp-ink` stand 9.5:1 (10:1 in Light), colours at most 9:1 and bright white at most 10:1, by blending each colour toward the background, which keeps its hue and lowers its saturation. Blueprint and Dark have their own ANSI palettes now. Claude Code writes its replies in the default foreground, so they follow; its accents come as fixed RGB colours and do not. A theme test checks these bounds.
  - Main keeps the choice (`AppearanceService`), in `<user data>/settings.json` with a `version` of 1, and sends each change to every page on `appearance:update`. Window, view and pop-out backgrounds follow, so nothing flashes the old colour before a page draws. A page has its theme before its first paint: its preload asks main for it at once (`appearance:now`, a synchronous call), and `theme.js`, a script in the page's `<head>`, sets `data-theme` before the body is parsed. `nativeTheme.themeSource` follows the choice, so native parts such as the folder picker and scroll bars look light or dark with it.
  - Settings: a gear button at the right of the window's header opens them in place of the shown Folder or the start screen; main hides the Folder's view and its pop-outs meanwhile, as for a hidden Folder, and gives the keyboard to the window's own page. A pick applies at once. Done, Escape, the gear again, or picking or adding a Folder closes them. A popup was the other choice: the shell page cannot draw over a Folder's view, which lies above it.
  - The choice is the Developer's alone, the same for every Folder: a theme per Folder would make switching Folders flash between looks.
- Keys in Settings, detail for [Look up the keys](../../usecase/blueprint/look_up_the_keys.md):
  - The list is data, `KEY_GROUPS` in `shell/key_sheet.ts`, under the colour themes in `Settings.tsx`. Each row names its chords by physical key code, as `terminal/keys.ts` reads them, and the label is drawn from the codes.
  - `key_sheet.test.ts` presses every Ctrl, Shift and Alt chord on the letters, digits, Tab and Insert through the three key readers in `terminal/keys.ts`. A chord a reader acts on must be in the list, and a chord in the list must act. A key added to `keys.ts` without a row fails the test.
  - Rows marked `mac` show only when `window.blueprint.platform` is `darwin`. Most Cmd keys come from the macOS app menu (`main/menu.ts`), not from the key readers. Cmd+F is read by `terminalKeyAction` when told it runs on macOS, since no menu item takes it.
  - Settings scroll inside the Folder area (`overflow-auto`), so the window's header and the sidebar stay put when the window is short.
  - Settings size by the Folder area, not the window, since the sidebar takes part of the window ([#119](https://github.com/karsanda/blueprint/issues/119)). The area is a CSS container: Settings are at most 460px wide and shrink below that. From `@4xl` (56rem of area) they grow to 960px in two columns, the settings and About on the left, Keys on the right. Keys is a container too: narrower than `@sm`, a chord wraps at its spaces, so what it does keeps room.
- Find in a terminal, detail for [Find text in a terminal](../../usecase/blueprint/find_text_in_a_terminal.md) ([#123](https://github.com/karsanda/blueprint/issues/123)):
  - `@xterm/addon-search`, from the same xterm commit as the other addons. Each `TerminalSession` loads one and keeps the bar's state (`FindState` in `terminal/find.ts`), which `FindBar.tsx` reads through `useSyncExternalStore`. The bar lives over the terminal's host, at its top right.
  - Ctrl+Shift+F is `find` in `terminalKeyAction`, so the terminal's own key handler opens the bar and the program gets nothing. A program would read Ctrl+Shift+F as Ctrl+F, which it still gets on Ctrl+F.
  - Typing and Enter call `findPrevious`, Shift+Enter `findNext`. With no selection, `findPrevious` starts at the end, so the newest match comes first; as the text grows it keeps the found match while it still matches. The count comes from `onDidChangeResults`, which numbers matches from the oldest. Past the addon's highlight limit (1000) it numbers no match, and the bar says "1000+ matches".
  - Matches are decorations, so they need `allowProposedApi`, already on for ligatures. Their colours (`FIND_MARKS` in `theme/xterm.ts`) blend the theme's amber into the background: 25% for each match, more and an amber border for the found one. Text on them stands at least 4.5:1. A decoration keeps the colour it was made with, so a theme change searches again from the found match.
  - Escape clears the marks but keeps the found match selected, ready to copy, and leaves the terminal scrolled where it was found. The bar keeps its text: opened again, it marks those matches again.
  - Not done yet: match case and regular expressions.
- The palette, detail for [Do an action by its name](../../usecase/blueprint/do_an_action_by_its_name.md) ([#125](https://github.com/karsanda/blueprint/issues/125)):
  - One table: a row of `KEY_GROUPS` that the palette can run carries an `action`, and `paletteEntries` in `shell/actions.ts` reads those rows, so a key and its palette entry never part. Its keys are the row's chords, with the Cmd row's on macOS. Actions with no key follow: Open Settings, each theme, each text size. Theme and size labels live in `shell/labels.ts`, shared with Settings. "Show the first to ninth open Folder" becomes one entry per open Folder, named, with Ctrl+Shift+1 to 9 for the first nine.
  - `paletteKey` in `terminal/keys.ts` reads Ctrl+Shift+P (Cmd+Shift+P on macOS) by physical key. The Folder page reads it in `installKeys`, in the capture phase, so the terminal never sees it; pop-outs too, each in its own window. The shell page reads it in `Shell.tsx`.
  - Where it opens: in the window the keyboard is in. A Folder page or a pop-out opens it there, with every action. The shell page opens its own on the start screen and in Settings, with only the actions that need no Folder (`inFolder: false`). While a Folder shows, the shell page cannot draw over it (its view lies above), so a press there, as in the sidebar, goes to main as `runFolderKey({ kind: 'palette' })`, and main sends `folder:palette` to the shown Folder's page.
  - The Folder page needs four calls that were the shell page's only: `getFolders` for the Folder names, and `setThemeChoice`, `setPreferences` and `setSettingsOpen`. Their audience is now `any`.
  - The palette takes the keyboard off the terminal the moment the key is pressed: keys typed before its field has focus went to the program in the first build. Closing gives it back to what had it (`finalFocus`), then the action runs a frame later, so an action that moves the keyboard, such as a new tab, has the last word.
  - Filtering: every word typed must be in the entry's title, in any case and order; the list keeps its own order. Find shows only when a terminal had the keyboard.
- Settings beyond the theme, kept in the same `<user data>/settings.json` (`version` 1) as the theme, by `PreferencesService` in `main/preferences.ts`. Each writer keeps the other's fields. A value this version does not know reads as its default. Main sends each change to every page on `preferences:update`.
  - Text size, detail for [Choose the text size](../../usecase/blueprint/choose_the_text_size.md): the size is every page's zoom (`ZOOM` in `shared/preferences.ts`: 0.9, 1, 1.15, 1.3), set by main on every web contents and on each page load. Chromium keeps one zoom per origin, and every Blueprint page is `blueprint://app`, so the shell page, the Folders' pages and the pop-outs share it. Terminals keep their 14px and refit through their resize observer, so programs hear their new size. The shell page measures the Folder area in its own, zoomed pixels: `setFolderArea` multiplies by the sender's zoom before main places the Folder views.
  - Notifications, for [Know when Claude needs me](../../usecase/blueprint/know_when_claude_needs_me.md) A2: `NeedsYouNotifier` asks `notificationsOn` before each notification. The marks and the title bar do not depend on it.
  - About, detail for [Check which versions I run](../../usecase/blueprint/check_which_versions_i_run.md): `main/about.ts` runs `claude --version` with the terminals' environment and a 5 s limit. Unpackaged, Electron's `app.getVersion()` is Electron's own, so Blueprint's comes from the package.json two folders above the built main script. The e2e fake `claude` answers `--version` without taking an instance number.
  - The log ([#121](https://github.com/karsanda/blueprint/issues/121)), `main/log.ts`: one file per launch, `<user data>/logs/blueprint-<start time>-<pid>.log`, under the user data on every system so each e2e launch keeps its own; macOS's `~/Library/Logs` would ignore the tests' home. A launch removes all but the last four before it starts its own. Each line is the time, the level and the text; a stack goes on indented lines.
  - Main's `console.warn` and `console.error` also write to the log, so every `Blueprint could not …` and `Review could not …` reaches it. So do uncaught errors and unhandled rejections in main, and each page's console warnings and errors, preload failures and ended renderers, through `web-contents-created`. Pages print no terminal text.
  - Written by main: the versions of Blueprint, Electron, Chromium and Node, and the system, at start; Claude Code's version once the login shell's environment is read; each Folder opened and closed; each terminal's start, with its program and pid, and its exit code and signal. Never a terminal's data, its arguments, a prompt or a file's content.
  - About names the file (`About.log`), and Show log asks main to show it in the file manager (`log:show`, `shell.showItemInFolder`). Linux has no app menu, so About is the one place for it.
- Text size ([#33](https://github.com/karsanda/blueprint/issues/33)), decided on 2026-11-30 while the Developer was away, so open to change:
  - A fixed size, no setting: the Developer reads Blueprint beside Ghostty, which draws Cascadia Code at 12pt (16px at 96 DPI) with cells 10% taller. Blueprint's terminals take the same: 16px, line height 1.1, in `theme/sizes.ts`. They were 13px.
  - Pane text grows with the terminals, a step smaller, as tokens in `tokens.css`: uppercase labels 11px (were 9.5), tab titles and menus 12.5px (10.5), the Changes pane's words 13px (12), paths and the difference 13.5px (11), counts 12px (10.5). Tabs are 32px tall (28). The window's chrome stays at 13px.
  - Checked on 2026-11-30 through XWayland: a terminal cell measures 9 × 20 px. Cascadia Code's advance at 16px is 9.4px, and its line, 10% taller, 20.5px. A side-by-side look with Ghostty was not possible: GNOME lets no tool here take a screenshot of another app.
  - Made a step smaller on 2026-12-02, on Ubuntu and macOS alike, after the Developer found 16px too big: terminals 14px (line height 1.1 kept), labels 10px, tab titles and menus 11.5px, the Changes pane's words 12px, paths and the difference 12.5px, counts 11px. Tabs are 30px tall. One set of sizes serves both systems, since CSS pixels are logical on both.
- shadcn/ui components ([#33](https://github.com/karsanda/blueprint/issues/33)), in `components/ui/`, written in shadcn's base-nova shape on Base UI and the Blueprint tokens, with square corners:
  - `dialog`: the close questions, for a tab and for a Folder. It keeps the `dialog` role, which the keys check for.
  - `toggle-group`: the Changes pane's This turn / This session switch. Each range is a toggle with `aria-pressed`; pressing the range that is on leaves it on.
  - `alert`: the notices under a terminal. It keeps the `status` role, since a notice reports and does not interrupt.
  - `input`: a tab's rename field. It keeps the `bp-tab-name` class, which keeps keys typed there in the field.
  - Hand-built still: the Changes rows, the pane menu (Base UI's menu, styled in place), and the sidebar.
