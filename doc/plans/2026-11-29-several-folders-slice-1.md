# Several Folders, Slice 1 (#32): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Blueprint window holds several open Folders, one shown at a time, added and switched from a sidebar. A Folder that is not shown keeps its Claude sessions and shells running, and its pop-out windows hide with it. Closing a Folder asks first while something in it works.

**Architecture:**
- **Main:**
  - Each open Folder gets its own runtime (`folders/runtime.ts`): terminals, status relay, review, notifier and lock. That is everything `index.ts` builds for its one Folder today.
  - IPC handlers find the runtime from `event.sender`.
  - The window's own page becomes the shell page. Each Folder's page is today's renderer page in a `WebContentsView` laid over the shell page's Folder area.
  - `folders/window.ts` owns the views, which one shows, their pop-outs, and closing.
  - The window's size and place move from each Folder's layout file to `<user data>/folders.json`.
- **Renderer:**
  - A new shell page (`shell.html`) draws the header, the sidebar and the start screen.
  - The Folder page (`index.html`) loses its header and start screen, and gains the Folder's close question.
- **Tests:** `launch()` gives the first Folder's page as `page`, as today, plus the shell page as `shell`. New helpers find a Folder's page, the pop-outs and the visible views.

**Tech Stack:** Electron 45.4.1 (`WebContentsView`), electron-vite 6.0.0, React 19.3.1, TypeScript 7.0.2, dockview-react 8.9.1, @base-ui/react 1.9.0, zustand 5.1.0, Vitest 5.1.1, @playwright/test 1.65.1. No new dependency.

**Spec:**
- [Work on several Folders](../../entries/usecase/blueprint/work_on_several_folders.md), Slice 1, and Basic Flow steps 1 to 7 and Alternative Flows 1 and 2.
- [Several Folders notes](../../entries/domain/folders/notes.md), the approved design. This plan builds the sections "The window", "Main process", the Slice 1 parts of "Sidebar" and "Remembering", and the spike under "Tests".
- Tracking issue: karsanda/blueprint#32.

## Global Constraints

- Linux first. Every page, Folder views and the shell page included, keeps `contextIsolation: true`, `sandbox: true` and `nodeIntegration: false`. Production code has no test-only branches beyond the existing e2e probe and `e2eLog`.
- Folder views keep Chromium's background throttling (no `backgroundThrottling: false`). Every Folder view gets the shell page's Folder area as its bounds, hidden views included. Only the shown view is visible (`setVisible`).
- Page URLs:
  - the shell page is `blueprint://app/shell.html`;
  - a Folder page is `blueprint://app/index.html?folder=<folderKey(folder)>`;
  - in `pnpm dev`, both are under `ELECTRON_RENDERER_URL` instead.
  - `rendererFile` already ignores the query.
- IPC:
  - Folder-page channels answer only a Folder view's page.
  - `folders:*` channels answer only the shell page.
  - Any other sender gets nothing: `send` handlers return without acting, and `invoke` handlers reject.
- Sidebar:
  - 200 px wide, fixed: `nav` with `aria-label="Folders"`;
  - a row per open Folder (`[data-folder="<id>"]`), holding a button named by the Folder's name, with `aria-current="true"` on the shown one, and a button named `Close <name>`;
  - at the bottom, a button named `Add Folder…` (with the ellipsis character).
  - No recent Folders, status lights or hiding yet: those are Slices 2 to 4.
- The header keeps `role="banner"`, `BLUEPRINT` and the shown Folder's path, and holds no button.
- The start screen keeps its copy and its `Open Folder` button, plus the problem line for a bad Folder argument.
- The Folder close question:
  - title `Close <folder name>?`, the name being the Folder's last path part;
  - one line per busy tab: `<tab> is still working.`, `<tab> is waiting for your answer.` or `<tab> is still running <program>.`;
  - buttons `Keep it` and `Close Folder`.
- `folders.json` is `{ "version": 1, "window": WindowBounds }`, written whole to `<file>.<pid>.tmp` and renamed. A file with a higher `version` is never overwritten. Layout files stay `version` 1 and are no longer given `window`.
- On quit, `e2eLog('before quit')` prints once.
- Commit messages follow the repo's style (a plain imperative sentence, no `feat:` prefix) and carry no Co-Authored-By or other attribution lines.

## Review Focus

- **Quitting, or closing the window, with Folder views open.** Every Folder page must get its `beforeunload` (layout saved with pop-outs in place) before its pop-outs close. No terminal may outlive the app, and the process must exit (#74 makes this area fragile). Task 4 tests quitting with two Folders.
- **Two Folders whose tabs share ids** (`claude-1`, `shell-1` in each). Keys, status signals, conversations and Changes must reach only their own Folder. Task 4 tests it.
- **A page calling a channel that is not its own.** The shell page starting a terminal, or a Folder page adding a Folder, must do nothing. Task 3 tests both.
- **A Folder another Blueprint already holds, added from the sidebar.** That Folder starts new conversations and says why, as a second window does today, and saves no layout. Task 4 tests it.
- **Closing the last open Folder.** The start screen comes back, and its Open Folder button works again. Task 6 tests it.

---

### Task 1: The window's size and place belong to the window

**Files:**
- Create: `src/main/folders/state.ts`, `src/main/folders/state.test.ts`
- Modify: `src/main/layout/store.ts` (export `isRecord`, `validWindow` and `newerVersion`), `src/main/index.ts` (start bounds, `keepWindowBounds`), `src/main/ipc.ts` (`folder:pick` no longer moves the window), `tests/e2e/layout.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface FoldersFile { version: 1; window?: WindowBounds }
  /** `<userData>/folders.json`. */
  export function foldersFile(userData: string): string
  /** The file, or null when it is missing, broken, or from another version. */
  export function readFoldersFile(file: string): FoldersFile | null
  /** Merges `patch` into the file and writes it whole through `<file>.<pid>.tmp`; a newer version is left alone. */
  export function writeFoldersFile(file: string, patch: { window?: WindowBounds }): void
  ```

- [ ] **Step 1: Commit this plan**

```bash
git add doc/plans/2026-11-29-several-folders-slice-1.md entries/domain/folders/notes.md
git commit -m "Plan Slice 1 of working on several Folders"
```

- [ ] **Step 2: Write the failing tests** in `src/main/folders/state.test.ts`, each in a fresh temp dir:
  - `'gives null for a missing file'`.
  - `'gives null for a broken file or another version'`: `{` and `{"version":2}` both give null.
  - `'reads the window bounds'`: `{version:1, window:{x:1,y:2,width:800,height:600,maximized:true}}` reads back equal.
  - `'drops bounds that are not numbers'`: `window: {x:'1', y:2, width:800, height:600}` gives `{ version: 1 }`.
  - `'writes the bounds and reads them back'`, leaving no `*.tmp` file in the dir.
  - `'leaves a newer version alone'`: a file holding `{"version":2,"other":true}` is byte-for-byte the same after `writeFoldersFile`.

- [ ] **Step 3: Run them to see them fail**

Run: `pnpm vitest run src/main/folders/state.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 4: Implement `state.ts`**, reusing the helpers `store.ts` now exports.

- [ ] **Step 5: Run them to see them pass**

Run: `pnpm vitest run src/main/folders/state.test.ts`
Expected: PASS.

- [ ] **Step 6: Move the window's bounds to `folders.json`**
  - `index.ts` opens the window at `readFoldersFile(foldersFile(userData))?.window`. Without it, it uses the window saved in the Folder's layout file, when a Folder was given.
  - `keepWindowBounds` writes `folders.json` always, not only for the Blueprint that holds the Folder, and never the layout file.
  - `folder:pick` no longer reads a layout's window or moves the window.

- [ ] **Step 7: Change the e2e tests** in `layout.spec.ts`:
  - `'the window comes back at the same size and place'` stays as it is. It reuses the home, so it now goes through `folders.json`.
  - Replace `'a Folder picked after the window opened gets its window back'` with `'the window keeps its place when a Folder is picked'`:
    - launch with `folder: null`;
    - set the bounds to 100, 80, 800 × 600;
    - give the Folder a layout file whose `window` is 300, 200, 700 × 500;
    - pick it, then check the bounds are still 100, 80, 800 × 600, within 2 px.
  - Add `'a window with no place of its own takes the place saved with its Folder'`: a layout file whose `window` is 100, 80, 800 × 600, and no `folders.json`, gives those bounds at launch.
  - Use the same Wayland exception as the first test.

- [ ] **Step 8: Run the checks**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm e2e`
Expected: all pass.

- [ ] **Step 9: Commit**: `git commit -m "Keep the window's size and place for the window, not for each Folder"`

---

### Task 2: One runtime per Folder, and IPC routed by sender

No visible change. Everything `index.ts` builds for its one Folder moves into a runtime, so the next tasks can make several.

**Files:**
- Create: `src/main/folders/runtime.ts`
- Modify: `src/main/status/relay.ts`, `src/main/status/relay.test.ts`, `src/main/ipc.ts`, `src/main/index.ts`

**Interfaces:**
- Produces:
  ```ts
  // status/relay.ts
  /** Whether a start key belongs to one of this relay's current starts. */
  owns(startKey: string): boolean

  // folders/runtime.ts
  export interface RuntimeShared {
    userData: string
    /** The run's review dir. Each Folder's review store goes in `<reviewRoot>/<folderKey>`. */
    reviewRoot: string
    /** The window the notifier brings forward. */
    win: BrowserWindow
    hookSettingsFor(startKey: string): string
    hookUrlFor(startKey: string): string
  }
  export interface FolderRuntime {
    /** `folderKey(folder)`. */
    readonly id: string
    readonly folder: string
    readonly deps: IpcDeps
    /** Ends the Folder's terminals, relay and review, and releases its lock if it holds it. */
    dispose(): void
  }
  /** `send` reaches this Folder's page only. */
  export function openRuntime(
    folder: string,
    shared: RuntimeShared,
    send: (channel: string, ...args: unknown[]) => void,
  ): Promise<FolderRuntime>

  // ipc.ts
  export interface IpcRoutes {
    /** The runtime deps of the Folder whose page sent the call; undefined refuses it. */
    depsFor(sender: WebContents): IpcDeps | undefined
  }
  export function registerIpc(routes: IpcRoutes, userData: string): void
  ```
  `IpcDeps` stays as it is.

- [ ] **Step 1: Write the failing test** in `relay.test.ts`: `'owns the start keys of its current starts only'`. After `register('claude-1', 'k1')`, `owns('k1')` is true and `owns('k2')` is false. After `register('claude-1', 'k2')`, `owns('k1')` is false. After `unregister('claude-1')`, `owns('k2')` is false.

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm vitest run src/main/status/relay.test.ts`
Expected: FAIL, `owns` is not a function.

- [ ] **Step 3: Implement `owns`**, then run the test to see it pass.

- [ ] **Step 4: Extract `openRuntime`** from `index.ts`:
  - it takes the lock with `holdFolder`;
  - it makes `<reviewRoot>/<id>`, then builds the `StatusRelay`, the `ReviewService` (opened with `keptReviewDir` only when it holds the Folder), the `TerminalManager` and the `NeedsYouNotifier`, all sending through `send`.
- [ ] **Step 5: Wire it in**:
  - `registerIpc` resolves every Folder channel through `routes.depsFor(e.sender)`. For now that is the window's own `webContents` while a runtime exists.
  - `folder:get` and `folder:pick` stay window-level. A pick disposes any runtime and opens a new one.
  - The hook listener hands a hook to the runtime whose `deps.relay.owns(startKey)`.
  - Quit calls `dispose()`.

- [ ] **Step 6: Run the checks**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm e2e`
Expected: all pass, with no e2e test changed.

- [ ] **Step 7: Commit**: `git commit -m "Give each Folder its own runtime, and route its calls by the page that sends them"`

---

### Task 3: The shell page, and the Folder in its own view

The window's page becomes the shell page: the header, the start screen and an empty Folder area. Each opened Folder's page is a `WebContentsView` over that area. One Folder still opens at a time from the UI, but `FolderWindow` already holds a list.

**Files:**
- Create:
  - main: `src/main/folders/list.ts`, `src/main/folders/list.test.ts`, `src/main/folders/window.ts`, `src/main/guard.ts`
  - renderer: `src/renderer/shell.html`, `src/renderer/src/shell/main.tsx`, `src/renderer/src/shell/Shell.tsx`
  - tests: `tests/e2e/shell.spec.ts`
- Move: `src/renderer/src/OpenFolder.tsx` to `src/renderer/src/shell/OpenFolder.tsx`
- Modify:
  - main: `src/main/index.ts`, `src/main/ipc.ts`
  - shared and preload: `src/preload/index.ts`, `src/shared/api.ts`
  - renderer: `src/renderer/src/App.tsx`, `electron.vite.config.ts` (renderer inputs `index.html` and `shell.html`)
  - tests: `tests/e2e/launch.ts`, and `tests/e2e/app.spec.ts`, `folder.spec.ts`, `window.spec.ts`, `keys.spec.ts`, `popout.spec.ts`, `layout.spec.ts`

**Interfaces:**
- Consumes: `openRuntime`, `FolderRuntime`, `RuntimeShared`, `IpcRoutes` (Task 2).
- Produces:
  ```ts
  // shared/api.ts
  export interface FolderEntry { id: string; folder: string }
  export interface FoldersState { open: FolderEntry[]; shown: string | null; problem?: string }
  export interface FolderArea { x: number; y: number; width: number; height: number }
  // BlueprintApi: pickFolder is removed. Added, for the shell page:
  getFolders(): Promise<FoldersState>               // 'folders:get'
  onFolders(cb: (state: FoldersState) => void): () => void   // 'folders:update'
  addFolder(): Promise<void>                        // 'folders:add': the picker, then add
  setFolderArea(area: FolderArea): void             // 'folders:area'

  // folders/list.ts
  export class FolderList<T extends { id: string }> {
    get entries(): readonly T[]
    get shown(): T | undefined
    find(id: string): T | undefined
    /** Appends `entry` and shows it. */
    add(entry: T): void
    /** Shows the entry with `id`; false, and nothing changes, for an id it does not hold. */
    show(id: string): boolean
    /** Removes the entry with `id`. Removing the shown one shows the next, else the previous, else none. */
    remove(id: string): T | undefined
  }

  // folders/window.ts
  export interface FolderHost { runtime: FolderRuntime; view: WebContentsView; popouts: Set<BrowserWindow> }
  /** It satisfies `IpcRoutes`, and `registerIpc(folders, userData)` now takes it. */
  export class FolderWindow implements IpcRoutes {
    constructor(win: BrowserWindow, shared: RuntimeShared, pageUrl: (file: string) => string, problem?: string)
    readonly hosts: FolderList<FolderHost>
    state(): FoldersState
    depsFor(sender: WebContents): IpcDeps | undefined
    isShell(sender: WebContents): boolean
    runtimeFor(startKey: string): FolderRuntime | undefined
    /** Opens a Folder in a new view and shows it; an open Folder is shown instead. */
    add(folder: string): Promise<void>
    /** The folder picker over the window, then `add` of the picked Folder. */
    pickFolder(): Promise<void>
    setArea(area: FolderArea): void
    /** Closes every Folder page (each saves its layout first), then its pop-outs and runtime. */
    closeAll(): Promise<void>
  }

  // guard.ts: moved from index.ts
  export function guardPage(contents: WebContents, mayOpen: (url: string) => boolean): void
  /** Allows only the pop-out page beside it, loaded once, and reports each pop-out window. */
  export function guardFolderPage(contents: WebContents, onPopout: (child: BrowserWindow) => void): void

  // tests/e2e/launch.ts
  export interface Launched {
    app: ElectronApplication
    page: Page // the first Folder's page, or the shell page when no Folder opened
    shell: Page
    log: string
    folder: string
    home: string
  }
  export async function folderPage(app: ElectronApplication, folder: string): Promise<Page> // waits for its probe
  export function popouts(app: ElectronApplication): Page[]
  export async function shownFolders(app: ElectronApplication): Promise<string[]> // folderKey of each visible view
  ```

- [ ] **Step 1: Write the failing tests** in `list.test.ts`:
  - `'shows what it adds'`: add a, then b. Entries are `[a, b]`, and b shows.
  - `'shows an entry it holds, and refuses one it does not'`: `show('a')` is true and a shows. `show('x')` is false and a still shows.
  - `'removing the shown entry shows the next one'`: `[a, b, c]` with b shown, remove b, and c shows.
  - `'removing the last entry while it shows shows the one before'`: `[a, b]` with b shown, remove b, and a shows.
  - `'removing the only entry leaves none shown'`.
  - `'removing a hidden entry keeps the shown one'`: `[a, b]` with b shown, remove a, and b still shows.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run src/main/folders/list.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Implement `FolderList`**, then run the tests to see them pass.

- [ ] **Step 4: Write the failing e2e tests** in `tests/e2e/shell.spec.ts`:
  - `'the Folder fills the space below the top bar'`: the Folder page's `innerWidth` and `innerHeight` equal the size of the shell page's `[data-folder-area]`, within 1 px. Poll, because the area reaches main after the first layout.
  - `'the top bar's page cannot start a terminal'`: `shell.evaluate(() => window.blueprint.startTerminal({ tabId: 'shell-9', kind: 'shell', cols: 80, rows: 24 }))` rejects or answers `ok: false`, and `fake-shell.start` keeps one line.
  - `'a Folder page cannot open a Folder'`: with `dialog.showOpenDialog` stubbed to count its calls, `page.evaluate(() => window.blueprint.addFolder())` rejects or does nothing, and the count stays 0.

- [ ] **Step 5: Run them to see them fail**

Run: `pnpm build && pnpm playwright test tests/e2e/shell.spec.ts`
Expected: FAIL: there is no `shell` on `Launched` and no shell page.

- [ ] **Step 6: Build the shell page**:
  - `shell.html` carries the CSP meta from `index.html`.
  - `shell/main.tsx` loads the fonts and `tokens.css`, but installs no probe, status or review.
  - `Shell.tsx`:
    - draws the header from `App.tsx` today, with the shown Folder's path;
    - below the header, an empty Folder area `[data-folder-area]`. A `ResizeObserver` sends its rounded `getBoundingClientRect()` through `setFolderArea`.
    - With no open Folder, the area shows `OpenFolder`, with `FoldersState.problem`, and its button calls `addFolder`.
    - It keeps `FoldersState` from `getFolders` and `onFolders`.
- [ ] **Step 7: Make the Folder page Folder-only**: `App.tsx` renders `<div className="bp-grid h-full"><Workspace /></div>`, with no header and no start screen.
- [ ] **Step 8: Build `FolderWindow`**, and load the shell page in the window:
  - **Views:**
    - each Folder view gets the main window's `webPreferences`, `#163b6a` as its background, `guardFolderPage`, and in unpackaged runs the F12 key;
    - every view gets the last area as its bounds; the shown one is visible and the others are hidden;
    - on a show, and whenever the window gains focus, the shown view's `webContents` takes the focus.
  - **Window title:** the shell page's own title changes are prevented (`win.on('page-title-updated', e => e.preventDefault())`). The window takes the shown Folder page's title, both when it changes and on a show.
  - **Routing:** `depsFor` matches a host's `view.webContents`.
    - The `folders:*` handlers check `isShell(e.sender)`.
    - `folder:get` answers a Folder page from its runtime. `folder:pick` goes.
    - `folders:add` calls `pickFolder`, which runs `dialog.showOpenDialog(win, { properties: ['openDirectory'] })`, then `add`.
    - A Folder that fails to open shows `dialog.showErrorBox('Blueprint could not open the Folder', message)` and is not added.
    - Every change sends `folders:update`. `problem` is cleared once a Folder opens.
  - **Startup:** the Folder from the command line is added at startup. A bad Folder argument becomes `problem`.
  - **Quit:**
    - The window's `close` and `before-quit` both wait for `closeAll()` first, which replaces today's main-window-first dance.
    - `closeAll` closes each page with `webContents.close({ waitForBeforeUnload: true })` and waits for `destroyed`. A page not destroyed after 3 s is closed without waiting.
    - Then `closeAll` closes the host's pop-outs, calls `runtime.dispose()` and removes the view.
    - `browser-window-focus` refreshes the shown Folder's review.
- [ ] **Step 9: Change `launch()`** to fill `shell`, which is the page whose URL ends in `/shell.html`. `page` is `folderPage(app, folder)` when `folder` is an existing directory, and `shell` otherwise. Add `folderPage`, `popouts` and `shownFolders`.
  - `folderPage` matches the URL suffix `index.html?folder=<folderKey(folder)>`, importing `folderKey` from `src/main/layout/store`.
  - `shownFolders` reads `BrowserWindow.getAllWindows()[0].contentView.children` in main and keeps the visible views with a `webContents`.
  - A hidden Folder's page takes `evaluate` only. Playwright's clicks and typing wait for frames a hidden page never draws.
- [ ] **Step 10: Repoint the tests that assumed one page per window:**
  - `app.spec.ts` and `folder.spec.ts`: read `getByRole('banner')` on `shell`. `'offers the folder picker when no Folder is given'` clicks Open Folder on `shell`, then expects the banner to show the dir and `folderPage(app, dir)` to resolve.
  - `window.spec.ts:31` and `keys.spec.ts:51`: `expect(popouts(app)).toHaveLength(0)`.
  - `keys.spec.ts:63`: paste into `webContents.getAllWebContents().find((w) => w.getURL().includes('index.html?folder='))`.
  - `popout.spec.ts`: the counts at lines 77, 88 and 448 become `popouts(app).length` of 0. The ones at 221 and 250 become 1, and line 222 finds the pop-out in `popouts(second.app)`.
  - `layout.spec.ts`, `'the window keeps its place when a Folder is picked'`: clicks Open Folder on `run.shell`.
- [ ] **Step 11: Run the checks**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm e2e`
Expected: all pass. If Playwright cannot reach a Folder view's page, stop and report it: the design's first spike exists for this.

- [ ] **Step 12: Commit**: `git commit -m "Draw the header and start screen in a shell page, and show the Folder's page in its own view"`

---

### Task 4: Several Folders, switched from the sidebar

**Files:**
- Create: `src/shared/folders.ts`, `src/shared/folders.test.ts`, `src/renderer/src/shell/Sidebar.tsx`, `tests/e2e/folders.spec.ts`
- Modify: `src/shared/api.ts`, `src/preload/index.ts`, `src/main/ipc.ts`, `src/main/folders/window.ts`, `src/renderer/src/shell/Shell.tsx`, `tests/e2e/launch.ts`

**Interfaces:**
- Consumes: `FolderWindow`, `FolderList`, `FoldersState` (Task 3).
- Produces:
  ```ts
  // shared/folders.ts
  /** How the sidebar names a Folder: its last part, and the folder above it, with the home folder as `~`. */
  export function folderLabel(folder: string, home: string): { name: string; parent: string }
  // shared/api.ts
  export interface FolderEntry { id: string; folder: string; name: string; parent: string }
  // BlueprintApi, for the shell page:
  showFolder(id: string): void // 'folders:show'
  // FolderWindow
  show(id: string): void
  // tests/e2e/launch.ts
  /** Adds a Folder from the sidebar as the Developer does, and gives its page. */
  export async function addFolder(run: Launched, folder: string): Promise<Page>
  ```

- [ ] **Step 1: Write the failing tests** in `folders.test.ts`:
  - `folderLabel('/home/p/Workspace/blueprint', '/home/p')` is `{ name: 'blueprint', parent: '~/Workspace' }`.
  - `folderLabel('/home/p/x', '/home/p')` is `{ name: 'x', parent: '~' }`.
  - `folderLabel('/srv/app', '/home/p')` is `{ name: 'app', parent: '/srv' }`.
  - `folderLabel('/home/pinto2/x', '/home/p')` is `{ name: 'x', parent: '/home/pinto2' }`: home must end at a path boundary.
  - `folderLabel('/', '/home/p')` is `{ name: '/', parent: '' }`.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run src/shared/folders.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Implement `folderLabel`** with `node:path`'s posix functions, then run the tests to see them pass.

- [ ] **Step 4: Write the failing e2e tests** in `folders.spec.ts`. Name them after the slice's test cases. Add Folders with `addFolder`, and show one by clicking its row's name button on `shell`.
  - `'given a Folder is open, when the Developer adds another Folder, then the window shows it with a Claude session there'`:
    - `shownFolders` is `[folderKey(B)]`;
    - the banner shows B, and B's row has `aria-current="true"`;
    - `probeText(pageB, 'claude-1')` has `claude ready`;
    - the first line of `claude2.start` has `cwd` B.
  - `'given two open Folders, when the Developer shows the first again, then its tabs and their output are as they were'`:
    - before adding B, record A's tab titles, `probeText` and `probeSize` of `claude-1`, and the lines of `claude.start` and `claude.size`;
    - after showing A again, `shownFolders` is `[folderKey(A)]`, and all of those are equal.
  - `'given a shell runs a program in one Folder, when the Developer shows another Folder, then the program keeps running'`:
    - with `shell: '/bin/sh'`, type `i=0; while [ $i -lt 600 ]; do i=$((i+1)); echo tick$i; sleep 0.1; done` and Enter into A's `shell-1`, and wait for `tick`;
    - add B and read A's highest tick through `probeText`;
    - after 2.5 s, A's highest tick is at least 10 more.
  - `'given an open Folder, when the Developer adds it again, then System shows it and opens no second copy'`:
    - after adding B, then A again, `shownFolders` is `[folderKey(A)]`;
    - two Folder pages exist, the sidebar has two rows, and `claude.instances` has two lines.
  - `'two Folders whose tabs share ids each get their own keys, status and Changes'`, in two `gitFolder()`s, with B shown:
    - typing `x` into B's `claude-1` reaches `claude2.input` and not `claude.input`;
    - typing `p` makes B's `[data-tab="claude-1"]` `data-status` `working`, while A's stays `idle`;
    - after `w`, `lastReview` on B lists `claude2-1.txt`, and A's lists nothing. Call `watchReview` on both pages first.
  - `'quitting with two Folders saves both layouts and leaves no terminal'`:
    - after `app.close()`, both Folders' layout files hold `dockview`;
    - the pids in `claude.start`, `claude2.start` and both `fake-shell` starts stop running within 3 s.
  - `'a Folder another Blueprint holds starts new conversations there and says why'`:
    - the first Blueprint opens X and sends `p` there, then waits 1 s, as `resume.spec.ts` does;
    - a second Blueprint on the same home opens another Folder, then adds X;
    - X's page there shows the status `This Folder is open in another Blueprint window, so a new conversation started.`

- [ ] **Step 5: Run them to see them fail**

Run: `pnpm build && pnpm playwright test tests/e2e/folders.spec.ts`
Expected: FAIL, `addFolder` finds no `Add Folder…` button.

- [ ] **Step 6: Build the sidebar and switching**:
  - **Sidebar:** `Sidebar.tsx` sits left of the Folder area, 200 px wide, with the hooks from Global Constraints. It stays there beside the start screen too, then holding only `Add Folder…`.
    - Each row shows `name`, and below it `parent` in small monospace.
    - The shown row is highlighted with `bg-bp-sel` and a 2 px `border-bp-line` left edge.
    - Its name button calls `showFolder`.
  - **Entries:** `FolderWindow.state()` labels each entry with `folderLabel(folder, os.homedir())`.
  - **`show(id)`:**
    - makes only that view visible;
    - sets the window title from its page;
    - gives it the focus;
    - refreshes its review;
    - sends `folders:update`.
  - **`folders:show`** calls `show`, only from the shell page.

- [ ] **Step 7: Run the checks**

Run: `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm e2e`
Expected: all pass.

- [ ] **Step 8: Commit**: `git commit -m "Add Folders from a sidebar and switch between them, each keeping its sessions and shells running"`

---

### Task 5: Pop-out windows hide with their Folder

**Files:**
- Modify: `src/main/folders/window.ts`, `tests/e2e/launch.ts` (move `popOut` and `ready` there from `popout.spec.ts`, exported), `tests/e2e/popout.spec.ts` (import them), `tests/e2e/folders.spec.ts`

**Interfaces:**
- Consumes: `FolderHost.popouts`, `guardFolderPage`'s `onPopout` (Task 3); `show` (Task 4).
- Produces: `export async function popOut(app: ElectronApplication, page: Page, title: string): Promise<Page>` and `export async function ready(page: Page): Promise<void>` in `launch.ts`, unchanged from `popout.spec.ts`.

- [ ] **Step 1: Write the failing e2e test** `'given a Folder has a popped-out pane, when the Developer shows another Folder, then that pane's window hides until its Folder shows again'`:
  - pop A's Shell out, then add B;
  - in main, the pop-out window's `isVisible()` is false;
  - show A again, and it is true;
  - typing `f` in the pop-out raises `probeRenders(pageA, 'shell-1')`.

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm build && pnpm playwright test tests/e2e/folders.spec.ts -g "popped-out"`
Expected: FAIL, the pop-out stays visible.

- [ ] **Step 3: Implement it**:
  - `onPopout` adds the child to its host's `popouts` and removes it on `closed`;
  - a pop-out that opens while its Folder is hidden is hidden at once;
  - `show(id)` hides the other hosts' pop-outs and shows the shown host's with `showInactive()`, so the main window keeps the focus.

- [ ] **Step 4: Run the checks**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm e2e`
Expected: all pass.

- [ ] **Step 5: Commit**: `git commit -m "Hide a Folder's pop-out windows while another Folder shows"`

---

### Task 6: Close a Folder

**Files:**
- Create: `src/renderer/src/workspace/closeFolder.ts`, `src/renderer/src/workspace/closeFolder.test.ts`, `src/renderer/src/workspace/FolderCloseDialog.tsx`
- Modify:
  - renderer: `src/renderer/src/workspace/CloseDialog.tsx` (extract `busyReason`), `src/renderer/src/workspace/Workspace.tsx` (mount and install), `src/renderer/src/shell/Sidebar.tsx` (the close button)
  - main, shared and preload: `src/main/folders/window.ts`, `src/main/ipc.ts`, `src/preload/index.ts`, `src/shared/api.ts`
  - tests: `tests/e2e/folders.spec.ts`

**Interfaces:**
- Consumes: `FolderList.remove` (Task 3); `show` (Task 4).
- Produces:
  ```ts
  // workspace/CloseDialog.tsx
  export type Reason = { kind: 'working' } | { kind: 'waiting' } | { kind: 'program'; program: string }
  /** Why closing a tab asks first, or null when it closes at once; `requestClose` uses it too. */
  export function busyReason(tabId: string): Promise<Reason | null>
  // workspace/closeFolder.ts
  export interface Busy { name: string; reason: Reason }
  export function folderCloseLines(busy: Busy[]): string[]
  /** Answers main's close request: confirms at once when nothing works, else shows the Folder and asks. */
  export function installFolderClosing(api: DockviewApi): () => void
  // BlueprintApi
  closeFolder(id: string): void                    // shell page, 'folders:close'
  onCloseFolderRequest(cb: () => void): () => void // Folder page, 'folder:close-request'
  showThisFolder(): void                           // Folder page, 'folder:show'
  confirmCloseFolder(): void                       // Folder page, 'folder:close-confirmed'
  // FolderWindow
  requestClose(id: string): void
  close(id: string): Promise<void>
  ```

- [ ] **Step 1: Write the failing test** in `closeFolder.test.ts`:
  - `folderCloseLines` of `[{ name: 'Claude 2', reason: { kind: 'working' } }, { name: 'Claude', reason: { kind: 'waiting' } }, { name: 'Shell 2', reason: { kind: 'program', program: 'vim' } }]` is `['Claude 2 is still working.', 'Claude is waiting for your answer.', 'Shell 2 is still running vim.']`;
  - `folderCloseLines([])` is `[]`.

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm vitest run src/renderer/src/workspace/closeFolder.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Implement `folderCloseLines`**, then run the test to see it pass.

- [ ] **Step 4: Write the failing e2e tests** in `folders.spec.ts`. Close a row by hovering it, then clicking `Close <name>`.
  - `'given Claude works in the shown Folder, when the Developer closes it and confirms, then its programs end and another open Folder shows'`:
    - with B added and A shown again, type `p` into A's `claude-1`, then close A;
    - A's page shows the dialog `Close <A's name>?` with `Claude is still working.`;
    - `Close Folder` ends the pids of A's claude and shell within 3 s;
    - the sidebar has only B's row, `shownFolders` is `[folderKey(B)]`, and A's page is closed.
  - `'Keep it leaves a working Folder open'`: the same up to the dialog, then `Keep it`. A's row stays and its claude pid still runs.
  - `'closing a Folder where nothing works closes it at once'`: with A idle and hidden behind B, closing A shows no dialog. A's row goes, and B stays shown throughout: `shownFolders` never holds A's key.
  - `'closing the last Folder brings back the start screen'`:
    - closing the only Folder leaves no row, and `shell` shows the `Open Folder` button;
    - picking another Folder through it opens that Folder's page.
  - `'a closed Folder keeps its layout'`:
    - rename A's `Shell` tab to `dev server` with the rename steps from `shells.spec.ts`, then close A while B is open;
    - adding A again shows the tab `dev server`.

- [ ] **Step 5: Run them to see them fail**

Run: `pnpm build && pnpm playwright test tests/e2e/folders.spec.ts -g "clos|Keep it"`
Expected: FAIL, no row has a close button.

- [ ] **Step 6: Implement closing**:
  - **Sidebar:** each row gets the `Close <name>` button, shown on hover. It calls `closeFolder(id)`.
  - **`requestClose(id)`** sends `folder:close-request` to that Folder's page.
  - **`installFolderClosing`:**
    - collects `busyReason` for each Claude and shell tab, by its title;
    - with none, it calls `confirmCloseFolder()`;
    - otherwise it calls `showThisFolder()` and opens `FolderCloseDialog`, whose `Close Folder` calls `confirmCloseFolder()`;
    - the dialog names the Folder by the last part of `getFolder()`'s path.
  - **`requestClose` in `CloseDialog`** keeps its behaviour through `busyReason`.
  - **`close(id)`** does what `closeAll` does for that host. It then removes it from `hosts`, applies the new shown host as `show` does (or the start screen when none is left), and sends `folders:update`.
  - **Senders:** `folder:show` and `folder:close-confirmed` act only for the sender's own Folder.

- [ ] **Step 7: Run the checks**

Run: `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm e2e`
Expected: all pass.

- [ ] **Step 8: Commit**: `git commit -m "Close a Folder from the sidebar, asking first while something in it works"`

---

### Task 7: Hands-on checks, and the entries

**Files:**
- Modify:
  - this slice's use case and notes: `entries/usecase/blueprint/work_on_several_folders.md`, `entries/domain/folders/notes.md`
  - entries that change because of it: `entries/usecase/blueprint/arrange_my_panes.md`, `entries/domain/workspace/notes.md`, `entries/domain/claude_sessions/notes.md`, `entries/domain/release/notes.md`

- [ ] **Step 1: Check it in the real app.** Build, then run `pnpm start -- <Folder>` with real Claude Code in two scratch Git Folders, and note what you see:
  - switching back and forth is instant, and a Claude session keeps working while hidden;
  - a session in a Folder hidden for ten minutes ends its turn on a question in plain text. Note how long it takes for its tab to show Needs you once you switch back, which is the #16 screen check under throttling.
  - Note each Folder page's memory, the RSS of its renderer process from `ps`.
  - Closing the window with both Folders open, then reopening on one of them, restores that Folder's layout and pop-outs.
- [ ] **Step 2: Record it** in the Folders notes, under a new `## Checked in the real app`.
  - If Needs you came late (more than about 5 s), add it to that section as a known gap for Slice 2 to handle.
  - Drop the line saying a pop-out's title names its Folder: pop-outs hide with their Folder, so a visible one always belongs to the shown Folder.
- [ ] **Step 3: Update the other entries:**
  - **The use case:** tick Slice 1's work items, with `([#32](https://github.com/karsanda/blueprint/issues/32))`.
  - **Arrange my panes:** Slice 2's second work item becomes "Restore the layout when the Folder opens again, and the window's size and place when Blueprint opens".
  - **Workspace notes, "Remembering the layout":**
    - the window's bounds now live in `folders.json`, and the layout file no longer gets them;
    - drop "A Folder picked after the window opened moves the window".
  - **Claude sessions notes:** "The lock goes on quit, and when the Developer picks another Folder" becomes "…, and when the Developer closes the Folder".
  - **Release notes:** the line "There is no Open item in a menu" becomes "The sidebar's Add Folder… opens another Folder in the same window ([#32](https://github.com/karsanda/blueprint/issues/32))".
  - **Folders notes, "Entries to update when building":** remove the items done here. Leave Know when Claude needs me (Slice 2) and Talk to Claude in a pane (Slice 4).
- [ ] **Step 4: Run every check**

Run: `sh scripts/check_links_integrity.sh && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm e2e`
Expected: `check-done`, then all pass.

- [ ] **Step 5: Commit**: `git commit -m "Record Slice 1 of several Folders as built and checked"`
