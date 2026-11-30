# Several Folders, Slice 2 (#32): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The sidebar marks each open Folder with the status of its most urgent Claude session, so the Developer sees when a hidden Folder needs them. Clicking a session's desktop notification shows that session's Folder, then focuses the session.

**Architecture:**
- **Folder page:** watches its own Claude statuses (the `useClaudeStatus` store) and tells main its most urgent one whenever that changes.
- **Main:** `FolderWindow` keeps each Folder's status and passes it to the shell page with the open Folders. A page that crashes or is replaced forgets it.
- **Shell page:** draws the status light at the start of each sidebar row.
- **Notifications:** a click shows the session's Folder (`FolderWindow.show`) before it sends `status:focus` to that Folder's page, which focuses the session as today.

**Tech Stack:** Electron 45.4.1, React 19.3.1, TypeScript 7.0.2, zustand 5.1.0, Vitest 5.1.1, @playwright/test 1.65.1. No new dependency.

**Spec:**
- [Work on several Folders](../../entries/usecase/blueprint/work_on_several_folders.md), Slice 2: Basic Flow steps 8 to 10, Alternative Flow 3.
- [Several Folders notes](../../entries/domain/folders/notes.md), the approved design: "Sidebar" (status light, and the page reporting its most urgent status) and "Notifications". The strip and the keys are Slice 3.
- [Know when Claude needs me](../../entries/usecase/blueprint/know_when_claude_needs_me.md), step 5.

## Global Constraints

- **Most urgent status:**
  - Needs you, then Working, then Idle.
  - A session that is not running (status `undefined` in `useClaudeStatus`) counts for nothing.
  - A Folder with no running Claude session has no status (`null`) and shows no light.
- **The sidebar's light:** `<span role="img" aria-label="<label>" data-status="<status>" class="bp-light">`.
  - Labels come from `STATUS_LABEL`: `Needs you`, `Working`, `Idle`.
  - It looks like a tab's light: 7 px square; Needs you filled `var(--bp-wait)`; Working filled `var(--bp-agent)`; Idle a 1 px `var(--bp-muted)` border.
  - It sits before the Folder's name, on the name's line.
- **The row's name button keeps its accessible name**, the Folder's name (Slice 1's tests find it by that). Its description gains the status label, before the parent path.
- **IPC:**
  - `folder:status` answers only a Folder view's page.
  - Its payload is `null` or a `ClaudeStatus`; anything else is ignored.
  - Main sends `folders:update` only when a Folder's status actually changes.
- **Notifications:**
  - Title and body stay as they are: `Needs you: <tab>` and `Claude Code is waiting for your answer in <folder name>.`
  - Still no notification while any Blueprint window is in front.
  - A click shows the Folder first, then focuses the session.
- **Code:** production code has no test-only branches beyond the existing e2e probe and `e2eLog`. Folder views keep Chromium's background throttling.
- **Commit messages** follow the repo's style (a plain imperative sentence, no `feat:` prefix) and carry no Co-Authored-By or other attribution lines.

## Review Focus

- **A Folder whose Claude sessions all ended, or that only has shells.** Its row shows no light, not the last status it had. Task 1 tests a Claude session that exits.
- **A page that reports its status on every signal.** Main tells the shell page only when a Folder's status changes, so typing in a busy session does not redraw the sidebar per key. Task 1 tests it.
- **A Folder page that crashed.** Its row shows no light rather than a stale Needs you. Task 1 tests it.
- **A status message from the shell page, or with a bad value.** It changes nothing. Task 1 tests both.
- **A notification for a session in a pop-out of a hidden Folder.** Clicking it shows the Folder, its pop-out comes back, and the pop-out window comes forward with the session. Task 2 tests it.

---

### Task 1: Each Folder's most urgent status in the sidebar

**Files:**
- Modify: `src/shared/status.ts`, `src/shared/status.test.ts`
- Modify: `src/shared/api.ts` (`FolderEntry`, the Folder page's `setFolderStatus`)
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc.ts` (`IpcRoutes.setStatusOf`, channel `folder:status`)
- Modify: `src/main/folders/window.ts`, `src/main/folders/window.test.ts`
- Create: `src/renderer/src/status/folderStatus.ts`; modify `src/renderer/src/main.tsx` to install it
- Create: `src/renderer/src/status/Light.tsx`, `src/renderer/src/status/light.css`; move the `.bp-light` rules there from `src/renderer/src/workspace/dockview.css`; `StatusLight.tsx` draws a `Light`
- Modify: `src/renderer/src/shell/Sidebar.tsx`
- Modify: `tests/e2e/folders.spec.ts`
- Modify: `entries/usecase/blueprint/work_on_several_folders.md` (tick Slice 2's first work item)

**Interfaces:**
- Produces:
  - `mostUrgent(statuses: Iterable<ClaudeStatus | undefined>): ClaudeStatus | null` in `src/shared/status.ts`.
  - `FolderEntry.status: ClaudeStatus | null` in `src/shared/api.ts`.
  - `setFolderStatus(status: ClaudeStatus | null): void` on `BlueprintApi`, the Folder page's. It sends `folder:status`.
  - `IpcRoutes.setStatusOf(sender: WebContents, status: ClaudeStatus | null): void`, implemented by `FolderWindow`.
  - `Light({ status }: { status: ClaudeStatus })` in `src/renderer/src/status/Light.tsx`.
  - `installFolderStatus(): () => void` in `src/renderer/src/status/folderStatus.ts`.

- [ ] **Step 1: Write the failing unit tests**

In `src/shared/status.test.ts`:

```ts
describe('mostUrgent', () => {
  it('takes Needs you over Working over Idle, and ignores sessions that are not running', () => {
    expect(mostUrgent(['idle', 'working', undefined, 'needs-you'])).toBe('needs-you')
    expect(mostUrgent(['idle', undefined, 'working'])).toBe('working')
    expect(mostUrgent(['idle', undefined])).toBe('idle')
  })
  it('gives null when no Claude session runs', () => {
    expect(mostUrgent([])).toBeNull()
    expect(mostUrgent([undefined, undefined])).toBeNull()
  })
})
```

In `src/main/folders/window.test.ts`, which already fakes `electron`, `../guard`, `../send` and `./runtime`: give the fake contents an `emit(event, ...args)` helper, then add:

```ts
it("puts a Folder page's status in the state, and tells the shell page once per change", async () => {
  const folders = folderWindow()
  await folders.add('/a')
  // The host's view holds the fake contents, typed as WebContents.
  const page = folders.hosts.entries[0]?.view.webContents
  if (!page) throw new Error('No Folder view')
  vi.mocked(sendTo).mockClear()
  folders.setStatusOf(page, 'working')
  folders.setStatusOf(page, 'working')
  expect(folders.state().open[0]?.status).toBe('working')
  expect(vi.mocked(sendTo)).toHaveBeenCalledTimes(1)
})

it('forgets the status of a Folder page that crashed', async () => {
  // setStatusOf(page, 'needs-you'), then fakes.views[0]?.webContents.emit('render-process-gone', {}, { reason: 'crashed' })
  // expect(folders.state().open[0]?.status).toBeNull()
})

it('ignores a status from a page that is no Folder page', async () => {
  // setStatusOf(new BrowserWindow().webContents, 'needs-you'): the shell page's contents; every entry's
  // status stays null
})
```

No type assertions: lint flags them. The fakes reach `setStatusOf` typed through `folders.hosts` and the mocked `BrowserWindow`.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm exec vitest run src/shared/status.test.ts src/main/folders/window.test.ts`
Expected: FAIL: `mostUrgent` and `setStatusOf` are not defined.

- [ ] **Step 3: Write the failing e2e tests** in `tests/e2e/folders.spec.ts`

Add a helper: `light(shell, folder)` is `row(shell, folder).locator('.bp-light')`. A hidden Folder's page takes `evaluate` only, so its Claude gets keys through `window.blueprint.write`.

```ts
test('given two open Folders, when a Claude session in the hidden one needs the Developer, then the sidebar marks that Folder as Needs you', async () => {
  // launch (A), ready(A), add B and wait for its 'claude ready'
  // A: window.blueprint.write('claude-1', 'p?')
  await expect(light(run.shell, run.folder)).toHaveAttribute('data-status', 'needs-you')
  await expect(nameButton(run.shell, run.folder)).toHaveAccessibleDescription(/^Needs you/)
  await expect(light(run.shell, b)).toHaveAttribute('data-status', 'idle')
})

test('given two open Folders, when a Claude session in the hidden one starts working, then the sidebar marks that Folder as working', async () => {
  // as above, with write('claude-1', 'p')
  await expect(light(run.shell, run.folder)).toHaveAttribute('data-status', 'working')
})

test("a Folder whose Claude session ended shows no light in the sidebar", async () => {
  // launch (A), ready(A), add B; A: write('claude-1', '~') (the fake claude exits)
  await expect(light(run.shell, run.folder)).toHaveCount(0)
  await expect(light(run.shell, b)).toHaveAttribute('data-status', 'idle')
})
```

- [ ] **Step 4: Run them to see them fail**

Run: `pnpm build && pnpm exec playwright test tests/e2e/folders.spec.ts -g "sidebar marks|shows no light"`
Expected: FAIL: no `.bp-light` in the rows.

- [ ] **Step 5: Implement**

- `mostUrgent`, as in Global Constraints.
- `FolderEntry.status`, `setFolderStatus` and the preload method.
- `ipc.ts`: `ipcMain.on('folder:status', …)` checks the payload with an `isStatus` guard (`null` or one of the three), then calls `routes.setStatusOf(e.sender, status)`.
- `FolderWindow`:
  - keeps `statuses = new WeakMap<FolderHost, ClaudeStatus>()`;
  - `setStatusOf` finds the host by sender, ignores an unknown sender or an unchanged status, and otherwise stores it and tells the shell page;
  - `state()` gives each entry `status: this.statuses.get(host) ?? null`.
  - The handlers that already forget `answering` (`did-navigate`, a main-frame `did-fail-load` that is not `ERR_ABORTED`) forget the status too, and so does a new `render-process-gone` handler. Each tells the shell page when a status went.
  - `apply()` and these paths share one private `tellShell()` that sends `folders:update` with `state()`.
- `installFolderStatus()` subscribes to `useClaudeStatus` and sends `mostUrgent(Object.values(tabs))` whenever it differs from the last one sent, the first value included. `main.tsx` installs it next to `installStatus()`.
- `Light` draws the span from Global Constraints and imports `light.css`. `StatusLight` keeps reading the store and returns `<Light status={status} />`. The tab light's look must not change.
- `Sidebar`'s row draws `<Light>` before the name when `entry.status` is not null. The light gets an id, and the name button's `aria-describedby` lists it before the parent path's id.

- [ ] **Step 6: Run the tests to see them pass**

Run: `pnpm exec vitest run src/shared/status.test.ts src/main/folders/window.test.ts && pnpm build && pnpm exec playwright test -g "sidebar marks|shows no light|status"`
Expected: PASS. The existing status and look tests (`status.spec.ts`, `look.spec.ts`) still pass, since the tab light did not change.

- [ ] **Step 7: Tick Slice 2's first work item** in the use case, with `([#32](https://github.com/karsanda/blueprint/issues/32))` as Slice 1's items have.

- [ ] **Step 8: Commit**

```bash
git add src tests/e2e/folders.spec.ts entries/usecase/blueprint/work_on_several_folders.md
git commit -m "Mark each open Folder in the sidebar with its most urgent Claude session's status"
```

### Task 2: A notification click shows its Folder

**Files:**
- Modify: `src/main/folders/runtime.ts` (`RuntimeShared.showFolder`, the notifier's focus callback)
- Modify: `src/main/index.ts` (gives `showFolder`)
- Modify: `src/main/folders/window.test.ts` (its `shared` fake gains `showFolder`)
- Modify: `tests/e2e/launch.ts`, `tests/e2e/notify.spec.ts` (move `stubDesktop` into `launch.ts`)
- Modify: `tests/e2e/folders.spec.ts`
- Modify: `entries/usecase/blueprint/work_on_several_folders.md`, `entries/usecase/blueprint/know_when_claude_needs_me.md`, `entries/domain/folders/notes.md`

**Interfaces:**
- Consumes: `FolderWindow.show(id: string): void` (Slice 1).
- Produces: `RuntimeShared.showFolder(id: string): void`.

- [ ] **Step 1: Move `stubDesktop` to `launch.ts`**

Export `stubDesktop(app, { focused, supported? })` from `launch.ts`, and import it in `notify.spec.ts`. One change: it stubs `isFocused` on every window, not only the first, since a test with a pop-out has two. It still records `windowCalls` from the shell page's window, found by its `/shell.html` URL. `shownNotifications` moves with it.

- [ ] **Step 2: Write the failing e2e tests** in `tests/e2e/folders.spec.ts`

```ts
test("given a hidden Folder's session needs the Developer, when the Developer clicks its notification, then System shows that Folder and focuses that session", async () => {
  // launch (A), ready(A), add B; stubDesktop(run.app, { focused: false })
  // A: write('claude-1', 'p?'); poll until one notification, whose body names basename(A)
  await run.app.evaluate(() => globalThis.shown?.[0]?.emit('click'))
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await expect
    .poll(() => run.page.evaluate(() => document.activeElement?.closest('[data-tab]')?.getAttribute('data-tab')))
    .toBe('claude-1')
})

test("clicking the notification of a session in a hidden Folder's pop-out shows the Folder and brings the pop-out forward", async () => {
  // launch (A), ready(A); pop = popOut(run.app, run.page, 'Claude'); count pop's window.focus calls as
  // popout.spec.ts's notification test does; add B; expect popoutVisible to be [false]
  // stubDesktop(run.app, { focused: false }); A: write('claude-1', 'p?'); one notification; emit its click
  await expect.poll(() => shownFolders(run.app)).toEqual([folderKey(run.folder)])
  await expect.poll(() => popoutVisible(run.app)).toEqual([true])
  await expect.poll(() => pop.evaluate(() => window.focusCalls)).toBeGreaterThan(0)
})
```

- [ ] **Step 3: Run them to see them fail**

Run: `pnpm build && pnpm exec playwright test tests/e2e/folders.spec.ts -g "clicks its notification|notification of a session"`
Expected: FAIL: B stays shown.

- [ ] **Step 4: Implement**

- `RuntimeShared.showFolder(id)`. In `openRuntime`, the notifier's focus callback calls `shared.showFolder(id)`, then `send('status:focus', tabId)`. Showing first makes the page visible, so the focus that `focusTab` defers to an animation frame runs.
- `index.ts` gives `showFolder: (id) => folders?.show(id)`. The `folders` variable is set once the window exists.

- [ ] **Step 5: Run the tests to see them pass**

Run: `pnpm build && pnpm exec playwright test -g "notification"`
Expected: PASS, including every test in `notify.spec.ts` and `popout.spec.ts`'s notification test.

- [ ] **Step 6: Update the entries**

- Use case: tick Slice 2's second work item (with the issue link).
- [Know when Claude needs me](../../entries/usecase/blueprint/know_when_claude_needs_me.md), step 5 becomes: "System brings the window forward, shows the session's Folder, and focuses the session." Follow `.agents/skills/usecase/SKILL.md`.
- Folders notes, "Entries to update when building": remove the first bullet, now done.
- Run `sh scripts/check_links_integrity.sh`. It must print only `check-done`.

- [ ] **Step 7: Run every check**

Run: `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm e2e`
Expected: all pass. The only lint warning is `lifecycle.spec.ts`'s `no-array-sort`, which main has too.

- [ ] **Step 8: Commit**

```bash
git add src tests/e2e entries
git commit -m "Show a notification's Folder before focusing its Claude session"
```
