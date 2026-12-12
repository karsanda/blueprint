---
type: Note
title: Several Folders
description: How one Blueprint window runs several Folders at once, and why it is built this way
---

Code-level detail for [Work on several Folders](../../usecase/blueprint/work_on_several_folders.md) ([#32](https://github.com/karsanda/blueprint/issues/32)).

## Why

The Developer works on two repositories in parallel, for example this one and another web app. While Claude Code works in one, they switch to the other to check on its Claude session, and they switch back when the first needs them. Both Folders stay live the whole time, in one Blueprint, in one window.

## Goals, non-goals, anti-goals

- Goals:
  - Several open Folders in one window, one shown at a time, switched from a sidebar.
  - A Folder that is not shown keeps every Claude session and shell running.
  - The sidebar shows which open Folder needs the Developer, even while hidden to a strip.
  - Recent Folders, and reopening the open Folders after a quit.
- Non-goals:
  - Several windows, each on its own Folder. The Developer wants one app.
  - Moving a tab or pane from one Folder to another, or a session that spans Folders.
  - Asking before quit. Quitting ends every session and shell, as it does today.
- Anti-goals, which make it a failure even if it works:
  - Switching restarts, refits or redraws a terminal's program, or loses any output.
  - A hidden Folder's Claude session waits and nothing shows it.
  - Hidden Folders make the shown one noticeably slower.
  - Two Folders mix up: a key, a status, a notification, a conversation or a Change reaches the wrong Folder.

## Approaches

Considered on 2026-11-29 with the Developer:

- **One page per Folder inside the one window. Picked.** Each open Folder gets its own copy of today's page in a `WebContentsView`. The window shows one of them beside the sidebar. The page keeps assuming one Folder, so its stores, keys, layout and probe stay as they are. Hidden pages keep running, so switching is instant. The work is in main: per-Folder state, and routing each IPC call by the page that sent it. Each page is its own renderer process, roughly 100 to 200 MB.
- **One page holding every Folder.** Less memory, but every renderer store is keyed by tab id and assumes one Folder. Two Folders both have `claude-1`, and hidden dockview instances must never fit their terminals to no size. Too broad and too fragile.
- **Show only the current Folder, rebuild on switch.** Hidden Folders' programs keep running in main, and their output is replayed into new terminals on switch. Replaying Claude Code's full-screen output is fragile, and switching is slow. It works against checking the other Folder quickly.
- Ruled out earlier in the same conversation:
  - A separate Blueprint for each Folder, as `blueprint <folder>` gives today. It means two apps, and the Developer wants to switch inside one.
  - Switching the one window and ending the old Folder's sessions, as the issue first sketched. Both Folders must keep running.

## Constraints

- Electron 45, one main process. `WebContentsView` needs Electron 30 or later.
- Pages are sandboxed, with context isolation. Main takes IPC only from Blueprint's own pages ([#37](https://github.com/karsanda/blueprint/issues/37)).
- Chromium allows about 16 WebGL contexts per renderer process ([#25](https://github.com/karsanda/blueprint/issues/25)). With one process per Folder, that limit is per Folder.
- On Wayland no app can place its window; only size and the maximized state come back.
- Ubuntu first. macOS follows the same design, with one Dock icon.

## The window

- One `BrowserWindow`. Its own page is a new small page, the shell page, which draws the header (`BLUEPRINT` and the shown Folder's path), the sidebar, and the start screen when no Folder is open.
- Each open Folder is a `WebContentsView` added to the window, loading today's renderer page. It gets the same `webPreferences`, the permission handler, and the navigation and pop-out guards `createWindow` gives the main window today. The Folder page drops its own header.
- Every Folder view has the same bounds: the window's content area below the header and right of the sidebar or strip. Main sets them on every resize and every sidebar toggle, on hidden views too, so a switch alone never resizes a terminal. On a real display a hidden page runs no `ResizeObserver` callbacks or animation frames, though: when the window is resized while a Folder is hidden, that Folder's terminals refit when it shows, and their programs redraw then. Only the shown view is visible (`setVisible`).
- A hidden Folder draws nothing. xterm draws the latest screen when its Folder shows again.
- Folder views keep Chromium's background throttling. Electron's docs say that turning it off on any page makes the whole window draw and swap frames, which would make hidden Folders slow the shown one. Status signals, conversations and notifications reach a hidden page by IPC, which is not throttled. Chromium could throttle a hidden page's timers, to once a second and, after five minutes hidden, to once a minute, and the screen check for questions no hook reports ([#16](https://github.com/karsanda/blueprint/issues/16)) runs on a timer. On the desktop it does not: a hidden Folder view still counts as visible, so its timers run at full rate, while it draws no frames. "Checked in the real app" below has the measurements.
- On a switch, main focuses the shown view's page. The page gives the keyboard back to the pane that had it.
- The window title follows the shown Folder's page title, which today lists the sessions that need the Developer. The sidebar marks cover the other Folders.
- Pop-out windows belong to their Folder's page, and hide with it: decided with the Developer on 2026-11-29. Switching hides the old Folder's pop-outs and shows the new Folder's, and one something else showed while its Folder was hidden hides again at the next switch. A minimized pop-out stays minimized, in the Dock or taskbar, while its Folder is hidden: a desktop does not bring back minimized a window that was hidden, but leaves it hidden with no entry at all (GNOME, and macOS by Electron's code). Brought back from there, it shows its Folder. A pop-out takes its frames from its Folder's page, so a pop-out kept open over a hidden page would freeze. Keeping them live would need hidden pages that draw.

## Main process

- One context per open Folder: its path, its key (`folderKey`, the layout file's name), whether it holds the Folder's lock, its view, and its own `ReviewService` and review store.
- IPC handlers find the context from `event.sender`. A pop-out's calls come from its opener's page, so they find the same context. A sender that is no Folder view and not the shell page is refused.
- Tab ids repeat across Folders: every Folder has `claude-1`. Terminals, the status relay, the notifier and the review must key by Folder and tab, never by tab alone. The hook listener stays shared: it routes by start key, which maps to one Folder's tab.
- Main sends each Folder's events to that Folder's page only.
- Opening a Folder takes its lock (`holdFolder`), as today. Closing it, or quitting, releases it.
- Closing a Folder: main asks its page whether a Claude session works or a shell runs a program. When nothing works, it closes at once, shown or not. Otherwise the page has its Folder shown first, then asks with the close question, naming what still works. On yes, main ends its terminals, closes its review, its view and its notifications, releases its lock and adds it to the recent Folders. The window shows the next open Folder, or the start screen. Main asks only a page that said it listens, which the page does when it subscribes to the request. A page that crashed, failed to load or has not loaded never said so, and neither did an error page in its place, so its Folder closes at once. Adding a Folder while it closes opens it again once it has closed, unless the window began closing meanwhile: once it does, nothing opens, since a Folder opened then would keep its lock after the quit.
- Quit closes every Folder. Each Folder page must save its layout with its pop-outs still in place before any of them closes, as the main window does today in `before-quit`.

## Sidebar

- 200 px wide, fixed. « at its top hides it to a 20 px strip with ☰, and ☰ shows it again. Either way, the shown Folder takes the keyboard back.
- OPEN lists the open Folders in the order they were added. Each row has the Folder's name, its parent path in small monospace (so two Folders with one name can be told apart), and the status light of its most urgent Claude session: Needs you, then working, then idle. The shown Folder is highlighted. A row shows × on hover, which closes that Folder.
- Each Folder page reports its most urgent status to main whenever it changes, and main passes the list to the shell page.
- A Folder whose page crashed, or was replaced by another document, shows no light until its page reports again.
- The strip shows the most urgent status among the Folders that do not show.
- The light's shape tells the status apart without colour ([#82](https://github.com/karsanda/blueprint/issues/82)): Needs you is a diamond (the square turned 45° and scaled to 0.85, so it stays about as wide), working a filled square, idle a hollow one. Its orange and Working's yellow differ by about 1.4:1, too little for red-green colour blindness. Tabs and sidebar rows share the one light, so both changed. The other options were a tinted Folder name, which marks only the sidebar, and colours further apart, which would change every theme.
- RECENT lists up to 10 Folders that are not open, the one closed last first. Opening a Folder takes it out; quitting leaves the list as it was, since the open Folders open again. A Folder that no longer exists is left out when the list is drawn, and leaves the list if the Developer clicks it. A row shows × on hover, "Remove <name> from the recent Folders": a right-click menu would be the only one in the sidebar, and hard to find. Main opens or removes only a path that is in the list.
- "+ Add Folder…" at the bottom opens the folder picker. Picking an open Folder shows it instead.
- The start screen, with no Folder open, shows the sidebar and the Open Folder button, and below it the recent Folders again. There, a picked Folder opens in the window as usual.

## Keys

The sidebar takes three Ctrl+Shift keys, which the keys table leaves free:

| Action | Key |
| --- | --- |
| Add a Folder | Ctrl+Shift+O |
| Hide or show the sidebar | Ctrl+Shift+B |
| Show the first to ninth open Folder | Ctrl+Shift+1 to 9 |

They go in the same key table as the workspace keys, so they act from any pane or pop-out, and never while the close question or a menu is open. The Folder page sends the action to main (`folders:key`), which takes it from the shell page or a Folder page. The shell page takes them too, unless a dialog or menu is open there. A number with no open Folder does nothing, and a second Ctrl+Shift+O while the folder picker is open opens no second one. On macOS, the menu gains File › Open Folder… with Cmd+O.

## Notifications

- A notification names its Folder, as today. Clicking it shows that Folder, then focuses the session.
- No notification shows while any Blueprint window is in front, as today. The sidebar mark is then the cue.

## Remembering

- `<user data>/folders.json`, written whole to a temporary file and renamed, like the layout files: `version`, `open` (the open Folders in order), `shown`, `recent`, `sidebar` (whether it shows) and `window` (its bounds). Fields a later Blueprint added stay.
- `open` and `shown` are written when a Folder opens, shows or closes, never while the window closes: quitting keeps them for the next start. A Folder counts as closed from the moment its close starts, so a quit before its page has closed does not bring it back. While a start opens the saved Folders, nothing is written until all have opened, and a saved Folder that fails to open joins the recent Folders.
- Whether each recent Folder still exists is checked when the list changes, not on every update to the shell page: a status change must not wait on a slow disk.
- The window's bounds now belong to the window, not to a Folder. The layout file keeps its dockview JSON and is no longer given a `window`. The first start with no `folders.json` takes the bounds from the opened Folder's layout file, if it has any.
- A Folder's layout file stays per Folder, unchanged otherwise.
- Starting with no Folder named opens the Folders that were open and still exist, one at a time so the sidebar keeps their order, and shows the one that was shown. Starting with a Folder named opens those and that one, and shows it. Each restored Folder resumes its conversations, as one Folder does today. A Folder argument that is not a folder still shows its problem, on the start screen, when nothing else opens.

## One Blueprint

- `app.requestSingleInstanceLock()`. A second start hands its arguments and working directory to the first, through `second-instance`, and exits with code 0. The first comes to the front, restored if minimized, and adds that Folder and shows it; with no Folder named, it only comes to the front. A path that is not a folder says so in an error box. On macOS it also takes the front from the app the Developer typed in. A second start while the first is still opening its Folders waits for them.
- `blueprint <folder>` still detaches from the terminal first. The detached copy then hands over and exits.
- The lock is per user data, so `pnpm dev` and the installed app still run side by side. They never share layouts or conversations.
- The per-Folder lock from [#29](https://github.com/karsanda/blueprint/issues/29) stays, unchanged (see [Claude sessions](../claude_sessions/notes.md)). It still guards an older Blueprint left running across an upgrade, which shares user data but takes no single-instance lock.
- The e2e tests of a second Blueprint on an open Folder skip the single-instance lock with `BLUEPRINT_E2E_OWN_INSTANCE=1`, which Blueprint honors only with `BLUEPRINT_E2E=1`.

## Tests

- The spike, done in Slice 1:
  - Playwright's Electron support reaches each `WebContentsView`'s page as a page of its own. The tests find a Folder's page by its URL, which names the Folder's key (`folderPage`).
  - Needs you in a Folder hidden for ten minutes, as in "The window" above, is measured on the desktop: see "Checked in the real app" below. The e2e tests cannot show it, since the headless display never hides a view either.
- One test opens two Folders whose tabs are both `claude-1`, and checks that typing, status and Changes reach the right one.

## Checked in the real app

Checked on 2026-11-30 on Ubuntu's GNOME desktop with two Folders, through XWayland: from the session that ran the checks, Electron hung before its first window on native Wayland, even as a bare app. The fake programs stood in for Claude Code, except where it says real Claude Code.

- Switching took 10 to 28 ms from the click to the other Folder's view showing. The keyboard went back to the pane that had it, and keys typed at once reached that Folder's Claude session only.
- A hidden Folder's view still reports `visibilityState: visible`. Its timers run at full rate (30 ticks of a 100 ms interval in 3 s), at the start and after 11 minutes hidden, and it draws about one frame a second. Every Blueprint process used under 0.2 % of a core while idle.
- After 11 minutes hidden, the trust question showed Needs you 105 ms after it appeared (the screen check), Working 53 ms after the prompt, and a question in plain text 52 ms after Claude Code's `Stop` hook. The shown Folder stayed idle.
- While a hidden Folder's shell printed 3 million lines, the shown Folder still drew 122 frames in 2 s, as many as with it idle.
- Real Claude Code in two Folders: both asked to trust their Folder and showed Needs you, the hidden one too. A prompt in the hidden one showed Working within 51 ms and its answer arrived; the other stayed idle.
- Closing the window with two Folders and a pop-out quit with code 0 and saved both layouts; reopening the first Folder brought its pop-out back.
- GNOME does not minimize a window when the app asks (`minimize()` changes nothing), and a window hidden and then given `minimize()` stays hidden, with no taskbar entry, after `showInactive()` too. So a minimized pop-out is never hidden.
- Memory (RSS): the shell page about 115 MB, each Folder page 144 to 159 MB.
- Known: under XWayland, Electron reports a display of 0 × 0 when the app starts, so the saved window size is not used and the window opens at 1280 × 800. This predates several Folders. Native Wayland is not checked.
- Known: at the default window size, a new Folder's Claude terminal refits by one column right after it starts, so Claude Code redraws once at startup. It is a startup refit, not one on switching Folders. The cause is not yet chased. The `look.spec.ts` column label test waits for it to settle.
- Not checked: native Wayland, macOS, and a pop-out the Developer minimizes from its title bar.

Slices 3 and 4, checked on 2026-11-30 on the same desktop through XWayland, with the fake programs:

- Hiding the sidebar widened the shown Folder's page from 1080 to 1260 px within 69 ms, and its page kept the keyboard. The strip showed Needs you 26 ms after a hidden Folder's session asked.
- Ctrl+Shift+1 showed the first Folder 5 ms after the key, sent to the page. The desktop's own keys were not sent: there is no tool here to type into a window on GNOME.
- A second start on a third Folder exited with code 0 after 86 ms. The running window, minimized before, came back un-minimized and focused, with that Folder shown 158 ms after the start.
- Closing a Folder listed it under RECENT, and a click opened it again. Quitting with three Folders and starting again with none named opened all three, in their order, with the last shown one shown, in 293 ms.
