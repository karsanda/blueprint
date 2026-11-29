# One review pane (#35) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The list of Changes and the difference of the picked one share one Changes pane, side by side when the pane is wide and stacked when narrow, with a draggable line between them whose sizes are kept per Folder.

**Architecture:**
- **Renderer, review:**
  - `review/arrangement.ts` holds the pure rules: which arrangement a width gives, and the list sizes read from the panel's params.
  - `ChangesPanel` becomes the whole pane: the list part and a `Difference` part (the old `DifferencePanel`, no longer a dockview panel).
  - Task 4 puts shadcn/ui's Resizable between the two parts and saves the sizes in the dockview panel's params.
- **Renderer, workspace:**
  - `workspace/mergeReview.ts` turns a saved layout that holds Changes and Difference apart into one with Changes in Difference's place, before `fromJSON`.
  - The default layout loses Difference and puts Changes on the right at full height.
- **Main:** nothing changes.

**Tech Stack:** As in build step 8 (Electron 45.4.1, electron-vite 6.0.0, React 19, TypeScript 7, dockview-react 8.9.1, @base-ui/react 1.9.0, zustand 5, Vitest 5, @playwright/test 1.65). One new dependency: `react-resizable-panels` 4.22.1.

**Spec:**
- [Review what Claude changed, Slice 4](../../entries/usecase/blueprint/review_what_claude_changed.md) and its Alternative Flow 7.
- Notes, the approved design:
  - [Review](../../entries/domain/review/notes.md), the section "The Changes pane";
  - [Workspace](../../entries/domain/workspace/notes.md), "Default layout" and the conversion under "Remembering the layout".
- Tracking issue: karsanda/blueprint#35.

## Global Constraints

- Linux first. Windows keep `contextIsolation: true`, `sandbox: true` and `nodeIntegration: false`. Production code has no test-only branches beyond the existing e2e probe.
- The pane keeps id `changes`, component `changes` and title `Changes`, with dockview's `hideClose`. No panel named `difference` exists after this change, and the `difference` component is not registered.
- DOM hooks the tests rely on:
  - the pane's root: `[data-tab="changes"]`, with `data-arrangement` set to `beside` or `above`;
  - the list part: `[data-part="list"]`, holding the header (`.bp-changes-head`, `.bp-changes-session`), the notes (`.bp-changes-note`) and the rows (`[data-path]`) as today;
  - the difference part: `[data-part="difference"]`, holding `.bp-diff-path`, `.bp-diff-row` and `svg.bp-cloud` as today;
  - the line between them (Task 4): the library's element with `role="separator"`.
- Values from the design:
  - beside at a pane width of 800 px or more, above below it;
  - a width of 0 keeps the arrangement the pane has;
  - the list's share defaults to 30 (beside) and 35 (above), in percent;
  - neither part gets below 15 percent.
- The sizes live in the panel's params as `listSize: { beside: number; above: number }`. They are written only when a drag or key ends.
- The layout file stays `version` 1.
- `react-resizable-panels` is pinned exactly to `4.22.1`, in `devDependencies` like every other renderer library. In this version plain numbers are pixels: percent sizes are passed as strings (`"30"`).
- Copy that stays as it is: `Pick a change to see its difference.`, `Binary file.`, `No changes yet.`
- Commit messages follow the repo's style (a plain imperative sentence, no `feat:` prefix) and carry no Co-Authored-By or other attribution lines.

## Review Focus

- **A Changes pane in a pop-out window.** Dragging the line must work there too. The library listens on the document it mounted in, so the pane rebuilds its divider when it moves to another window. Task 4 adds the pop-out drag test.
- **A saved `listSize` that is junk**, from a hand edit or a newer Blueprint: strings, out of range, missing or null. Each value falls back to its own default. Task 1 tests it.
- **A Changes pane hidden behind a zoomed pane or another tab** has width 0. It keeps its arrangement instead of flipping to above and back. Task 1 tests it.
- **An old layout that is not the old default:** Changes stacked with other tabs, Difference floating or popped out, or Changes popped out alone. Task 2 tests each.
- **The picked file across an arrangement change.** The difference part remounts when the arrangement flips, and must still show the picked file. Task 3's narrowing test checks it.

---

### Task 1: The arrangement rules

**Files:**
- Create: `src/renderer/src/review/arrangement.ts`
- Test: `src/renderer/src/review/arrangement.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Arrangement = 'beside' | 'above'
  export const BESIDE_MIN_WIDTH = 800
  export const MIN_PART_SIZE = 15
  export interface ListSize { beside: number; above: number }
  export const DEFAULT_LIST_SIZE: ListSize // { beside: 30, above: 35 }
  /** The arrangement for a pane `width` px wide; 0 keeps `current`. */
  export function arrangementFor(width: number, current: Arrangement): Arrangement
  /** The list sizes in a panel's params; each value that is not a number from 15 to 85 gives its default. */
  export function readListSize(params: unknown): ListSize
  ```

- [ ] **Step 1: Commit the approved design and this plan**

```bash
git add entries/usecase/blueprint/review_what_claude_changed.md entries/domain/review/notes.md entries/domain/workspace/notes.md entries/domain/claude_sessions/notes.md doc/plans/2026-11-29-one-review-pane.md
git commit -m "Design one Changes pane for the list and the difference, and plan it"
```

- [ ] **Step 2: Write the failing tests**

```ts
describe('arrangementFor', () => {
  it('puts the list beside from 800 px', () => {
    expect(arrangementFor(800, 'above')).toBe('beside')
    expect(arrangementFor(1200, 'above')).toBe('beside')
  })
  it('puts the list above below 800 px', () => {
    expect(arrangementFor(799, 'beside')).toBe('above')
  })
  it('keeps the arrangement at width 0', () => {
    expect(arrangementFor(0, 'beside')).toBe('beside')
    expect(arrangementFor(0, 'above')).toBe('above')
  })
})

describe('readListSize', () => {
  it('gives the defaults without params', () => {
    expect(readListSize(undefined)).toEqual({ beside: 30, above: 35 })
    expect(readListSize({ listSize: null })).toEqual({ beside: 30, above: 35 })
  })
  it('keeps saved sizes', () => {
    expect(readListSize({ listSize: { beside: 40, above: 50 } })).toEqual({ beside: 40, above: 50 })
    expect(readListSize({ listSize: { beside: 15, above: 85 } })).toEqual({ beside: 15, above: 85 })
  })
  it('replaces each unusable size with its default', () => {
    expect(readListSize({ listSize: { beside: '40', above: 90 } })).toEqual({ beside: 30, above: 35 })
    expect(readListSize({ listSize: { beside: Number.NaN, above: 20 } })).toEqual({ beside: 30, above: 20 })
    expect(readListSize({ listSize: { beside: 10 } })).toEqual({ beside: 30, above: 35 })
  })
})
```

- [ ] **Step 3: Run them to see them fail**

Run: `pnpm vitest run src/renderer/src/review/arrangement.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 4: Implement `arrangement.ts`** with the interfaces above. 85 is `100 - MIN_PART_SIZE`.

- [ ] **Step 5: Run them to see them pass**

Run: `pnpm vitest run src/renderer/src/review/arrangement.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/src/review/arrangement.ts src/renderer/src/review/arrangement.test.ts
git commit -m "Decide the Changes pane's arrangement from its width, and read its list sizes"
```

### Task 2: Turn an old layout's two review panes into one

**Files:**
- Create: `src/renderer/src/workspace/mergeReview.ts`
- Test: `src/renderer/src/workspace/mergeReview.test.ts`

**Interfaces:**
- Produces: `export function mergeReview(saved: SerializedDockview): SerializedDockview`. It returns a new layout and never changes `saved`. Task 3 calls it.

The rules, which the tests pin:
- A layout with no `difference` panel comes back unchanged.
- Group states sit in three places: the leaves of `grid.root`, each `floatingGroups[i].data` (or the leaves of its `grid.root`), and the same for `popoutGroups`. Edge groups are not used. In each group state:
  - `'changes'` leaves `views`, and `'difference'` becomes `'changes'` in its place;
  - `activeView`:
    - `'difference'` becomes `'changes'`;
    - an `activeView` of `'changes'` stays when the group also held Difference, and becomes `views[0]` when it did not;
    - any other `activeView` stays.
- A group that had views and has none left is removed:
  - a grid leaf leaves its branch, and its `size` is added to the next sibling, else the previous one;
  - a branch left with no children goes the same way;
  - a floating or popout entry whose only group is gone is dropped;
  - a dropped popout entry's `gridReferenceGroup` leaf goes with it when that leaf holds no views;
  - a group that already had no views is left alone, such as a popped-out pane's place in the grid.
- `activeGroup` naming a removed group is deleted.
- `panels.changes` becomes `panels.difference` with `id: 'changes'`, `contentComponent: 'changes'`, `title: 'Changes'` and no `params`. `panels.difference` is deleted.

- [ ] **Step 1: Write the failing tests**

Build layouts with small helpers in the test: `leaf(id, views, size, activeView = views[0])` and `branch(size, children)`. The panels come from `reviewPanel(id)` (`{ id, contentComponent: id, title }`) and `terminal(id)`. Tests:

- `'leaves a layout without Difference as it is'`: `mergeReview(layout)` deep-equals the layout.
- `'puts Changes in the place of Difference and closes the old Changes pane'`. The old default is `root = branch(800, [leaf('1', ['changes'], 250), branch(1030, [branch(500, [leaf('2', ['claude-1'], 515), leaf('3', ['difference'], 515)]), leaf('4', ['shell-1'], 300)])])`, with `activeGroup: '2'`. The result's root is `branch(800, [branch(1280, [branch(500, [leaf('2', ['claude-1'], 515), leaf('3', ['changes'], 515)]), leaf('4', ['shell-1'], 300)])])`. Its `panels.changes` equals `{ id: 'changes', contentComponent: 'changes', title: 'Changes' }`, `panels.difference` is undefined, and `activeGroup` is `'2'`.
- `'keeps the other tabs of the old Changes pane'`: `leaf('1', ['changes', 'shell-2'], 250, 'changes')` becomes `leaf('1', ['shell-2'], 250, 'shell-2')`.
- `'keeps the place and the active tab of Difference'`:
  - `leaf('3', ['claude-2', 'difference'], 515, 'difference')` becomes `['claude-2', 'changes']`, active `'changes'`;
  - with active `'claude-2'`, it stays `'claude-2'`.
- `'a floating Difference gives a floating Changes'`: `floatingGroups: [{ data: { views: ['difference'], activeView: 'difference', id: '5' }, position }]` gives `views: ['changes']`, `activeView: 'changes'`, and the same `position`.
- `'a popped-out old Changes pane goes, with its place in the grid'`:
  - `popoutGroups: [{ data: { views: ['changes'], id: '6' }, gridReferenceGroup: '7', position: null }]`, with `leaf('7', [], 250)` in the grid;
  - the result has no popout entry and no leaf `'7'`, and the sibling after `'7'` grew by 250.
- `'a layout with Difference and no Changes gets Changes in its place'`.
- `'drops an activeGroup that named the old Changes pane'`: `activeGroup: '1'` is undefined in the result.
- `'does not change the layout it is given'`: deep-equal to a `structuredClone` taken before the call.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run src/renderer/src/workspace/mergeReview.test.ts`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Implement `mergeReview`** in `mergeReview.ts`, starting from `structuredClone(saved)`. Import the types from `dockview-react`.

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run src/renderer/src/workspace/mergeReview.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/workspace/mergeReview.ts src/renderer/src/workspace/mergeReview.test.ts
git commit -m "Turn a saved layout's Changes and Difference panes into one Changes pane"
```

### Task 3: One Changes pane

**Files:**
- Modify: `src/renderer/src/review/ChangesPanel.tsx`
- Rename and modify: `src/renderer/src/review/DifferencePanel.tsx` → `src/renderer/src/review/Difference.tsx`
- Modify: `src/renderer/src/workspace/Workspace.tsx` (the `components` map)
- Modify: `src/renderer/src/workspace/defaultLayout.ts`
- Modify: `src/renderer/src/workspace/persist.ts`
- Modify: `src/renderer/src/workspace/dockview.css`
- Create: `tests/e2e/review_pane.spec.ts`
- Modify: `tests/e2e/review.spec.ts`, `layout.spec.ts`, `arrange.spec.ts`, `keys_workspace.spec.ts`, `floating.spec.ts`, `popout.spec.ts`, `sessions.spec.ts`, `shells.spec.ts`, `look.spec.ts`, `tests/shots/shots.spec.ts`
- Modify: `entries/usecase/blueprint/review_what_claude_changed.md` (tick Slice 4's first and third work items)

**Interfaces:**
- Consumes:
  - `arrangementFor`, `Arrangement` and `DEFAULT_LIST_SIZE` (Task 1);
  - `mergeReview` (Task 2).
- Produces:
  - `export function Difference(): JSX.Element`, the picked Change's difference. Its root is `<div className="bp-review-part bp-diff" data-part="difference">`.
  - `ChangesPanel` renders `<div className="bp-changes" data-tab="changes" data-arrangement={arrangement}>`, holding the list part, then the difference part.
  - `useArrangement(api: IDockviewPanelProps['api']): Arrangement`, local to `ChangesPanel.tsx`. It starts at `arrangementFor(api.width, 'above')`, and follows `api.onDidDimensionsChange` through `arrangementFor(width, current)`.

- [ ] **Step 1: Write the failing tests** in `tests/e2e/review_pane.spec.ts`. Use `gitFolder`, `launch`, `probeText` and `typeInto` from `./launch`, and these helpers:

```ts
const pane = (page: Page) => page.locator('[data-tab="changes"]')
const listPart = (page: Page) => pane(page).locator('[data-part="list"]')
const diffPart = (page: Page) => pane(page).locator('[data-part="difference"]')
const row = (page: Page, path: string) => listPart(page).locator(`[data-path="${path}"]`)
const changesGroup = (page: Page) =>
  page.locator('.dv-groupview', { has: page.locator('.dv-tab', { hasText: /^\s*Changes\s*$/ }) })
```

  - `'picking a listed file shows its difference while the list stays in view'`:
    - launch on `gitFolder()`, wait for `claude ready`, type `pe` into `claude-1`, and click `row(page, 'notes.txt')`;
    - `diffPart(page).locator('.bp-diff-row[data-kind="add"]')` contains `notes: changed by Claude`;
    - `row(page, 'notes.txt')` is visible;
    - the active tab of `changesGroup(page)` is still `Changes`;
    - `pane(page)` has `data-arrangement` `above`, and the list's bottom is at most the difference's top + 1.
  - `'narrowing a wide Changes pane moves the list above the difference'`:
    - after picking `notes.txt` as above, click `changesGroup(page).getByRole('button', { name: 'Zoom pane' })`;
    - `data-arrangement` is `beside`, the list's right edge is at most the difference's left edge + 1, and their tops are within 2 px;
    - the difference still contains `notes: changed by Claude`;
    - click `Zoom out`: `data-arrangement` is `above`, the list sits above the difference, and the difference still contains it.

  In `tests/e2e/layout.spec.ts` add `'a layout saved with Changes and Difference apart opens as one Changes pane'`:
  - use `layoutFileOf` and `writeLayoutFile` with the old default:
    - its root is the branch `[leaf '1' ['changes'] 250, branch 1030 [branch 500 [leaf '2' ['claude-1'] 515, leaf '3' ['difference'] 515], leaf '4' ['shell-1'] 300]]`;
    - each leaf is `{ type: 'leaf', data: { views, activeView: views[0], id }, size }`, and each branch is `{ type: 'branch', data: children, size }`;
    - the grid has `width: 1280`, `height: 800` and `orientation: 'HORIZONTAL'`, and the layout has `activeGroup: '2'`;
  - its panels are `panel('claude-1', 'Claude', 'claude')`, `panel('shell-1', 'Shell', 'shell')`, `{ id: 'changes', contentComponent: 'changes', title: 'Changes' }` and `{ id: 'difference', contentComponent: 'difference', title: 'Difference' }`;
  - after launch:
    - there are 3 groups, no tab `Difference`, and one tab `Changes`;
    - the Changes group's x is at least Claude's right edge − 1, and its top is within 2 px of Claude's;
    - `[data-tab="changes"] [data-part="difference"]` is attached.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm build && pnpm exec playwright test tests/e2e/review_pane.spec.ts && pnpm exec playwright test tests/e2e/layout.spec.ts -g "one Changes pane"`
Expected: FAIL. There is no `data-part`, and the old layout opens with a Difference tab.

- [ ] **Step 3: Build the pane.**
  - `Difference.tsx` is the old `DifferencePanel` body under its new root.
  - `ChangesPanel` drops `containerApi.getPanel('difference')?.api.setActive()`. Picking only calls `useReview.getState().pick(path)`.
  - The list part is `<div className="bp-review-part" data-part="list">`, with the header, notes and rows as today. Its `flexBasis` is `${DEFAULT_LIST_SIZE[arrangement]}%`; Task 4 replaces this with the divider.
  - In `dockview.css`:
    - `.bp-changes` becomes the root: full height, `display: flex`, `flex-direction: row` when beside and `column` when above, no padding, no overflow;
    - today's `.bp-changes` padding, overflow and font move to `.bp-review-part`;
    - the difference part takes the rest (`flex: 1; min-width: 0; min-height: 0`);
    - a 1 px `var(--bp-line-faint)` rule separates the two parts.
  - `Workspace.tsx` drops `difference` from `components`.
  - `persist.ts`:
    - `EXPECTED` keeps only `changes`;
    - `restoreLayout` passes `mergeReview(saved)` to `api.fromJSON`.
  - `defaultLayout.ts`:
    - add Changes right of the first Claude tab, with no `initialWidth`, so it takes half;
    - then add the missing shell below Claude;
    - Difference is gone;
    - update its doc comment.

- [ ] **Step 4: Run the new tests to see them pass**

Run: the command from Step 2.
Expected: PASS.

- [ ] **Step 5: Update the existing tests to the one pane.**
  - **Group counts:** every `.dv-groupview` count in these specs drops by one, since the default layout has one pane fewer: `layout.spec.ts`, `arrange.spec.ts`, `floating.spec.ts`, `keys_workspace.spec.ts`, `sessions.spec.ts` (5 → 4) and `shells.spec.ts` (3 → 2). Hand-built layouts follow the same rule: `claudeAndShell()` plus Changes is 2 groups.
  - **Difference selectors:** `[data-tab="difference"]` becomes `[data-tab="changes"] [data-part="difference"]` in `review.spec.ts`, `look.spec.ts` and `tests/shots/shots.spec.ts`.
  - **`review.spec.ts`:** the default layout test becomes `'the default layout puts Claude over the shell on the left, and Changes on the right at full height'`. Within 10 px:
    - Claude's left edge is the dock's, and Shell's left edge is Claude's;
    - Shell's top is below Claude's bottom − 10;
    - Changes' left edge is at least Claude's right edge − 10;
    - Changes' top, height and right edge are the dock's;
    - Changes' width is half the dock's, within 20 px;
    - `[data-tab="changes"]` has `data-arrangement` `above`.
  - **`layout.spec.ts`:**
    - `'the layout is the same when the Developer reopens the Folder'` drags the sash at Changes' left edge 100 px to the left, so Changes grows.
    - `'a layout saved without the review panes gets them back'` becomes `'a layout saved without the Changes pane gets it back'`. It expects 2 groups, Changes' left edge at least Claude's right edge, and no Difference.
  - **`arrange.spec.ts`:**
    - the sash test resizes the gap between Claude and Changes;
    - the zoom test expects the zoomed Claude wider than `claudeBefore.width + changesBefore.width / 2`.
  - **`keys_workspace.spec.ts`:**
    - from Claude, Ctrl+Shift+L makes Changes the active group;
    - H returns the keyboard to `claude-1`, and a second H keeps it there, at the edge;
    - J puts it in `shell-1`, and K makes the Shell group inactive;
    - Ctrl+Shift+Alt+L moves Claude into the Changes pane: 2 groups, with `Claude` the active tab of the Changes group;
    - update the comment about panes tying for "above".
  - **`floating.spec.ts`:** use Changes as the sample pane.
    - After Float then Dock, Changes' left edge is at least Claude's right edge − 1.
    - `'Dock with the neighbour gone docks at the right edge'` first drops Shell into the Claude pane, so Claude 2 is the only pane left of Changes. Then it opens Claude 2, floats Changes, closes Claude 2 and docks.
  - **`popout.spec.ts`:** `"direction keys skip a popped-out pane's empty place"` pops out Claude, then from `shell-1`:
    - Ctrl+Shift+K leaves the keyboard in `shell-1`;
    - Ctrl+Shift+Alt+K leaves the Shell tab in its group;
    - Ctrl+Shift+L makes Changes the active group.
  - **`sessions.spec.ts`:** `tab(second.page, 'Difference')` has count 0.

- [ ] **Step 6: Run the whole check**

Run: `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm e2e`
Expected: all pass.

- [ ] **Step 7: Tick Slice 4's first and third work items**, then commit.

```bash
git add -A src tests entries/usecase/blueprint/review_what_claude_changed.md
git commit -m "Show the list and the difference in one Changes pane, beside or above by its width"
```

### Task 4: The line between the list and the difference

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml` (`react-resizable-panels` 4.22.1)
- Create: `src/renderer/src/components/ui/resizable.tsx`
- Modify: `src/renderer/src/review/ChangesPanel.tsx`
- Modify: `src/renderer/src/workspace/dockview.css`
- Modify: `tests/e2e/review_pane.spec.ts`, `tests/e2e/popout.spec.ts`
- Modify: `entries/usecase/blueprint/review_what_claude_changed.md` (tick the second work item)

**Interfaces:**
- Consumes:
  - `readListSize`, `ListSize`, `MIN_PART_SIZE` and `Arrangement` (Task 1);
  - the pane and its `data-part` elements (Task 3).
- Produces: in `components/ui/resizable.tsx`, shadcn/ui's three wrappers:
  - `ResizablePanelGroup` over the library's `Group`, with `data-slot="resizable-panel-group"`;
  - `ResizablePanel` over `Panel`, with `data-slot="resizable-panel"`;
  - `ResizableHandle` over `Separator`, with `data-slot="resizable-handle"`.

  Each takes its primitive's props and merges `className` with `cn`. The handle is a 1 px rule in `var(--bp-line-faint)`, `var(--bp-line)` when hovered, focused or dragged. It has a wider hit area and square corners.

- [ ] **Step 1: Write the failing tests.** In `review_pane.spec.ts`, add a helper:

```ts
const separator = (win: Page) => win.locator('[data-tab="changes"] [role="separator"]')
/** Drags the line between the list and the difference by (dx, dy). */
async function dragLine(win: Page, dx: number, dy: number): Promise<void> {
  const b = (await separator(win).boundingBox())!
  await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await win.mouse.down()
  await win.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 10 })
  await win.mouse.up()
}
```

  Each test types `pe` first, so the list and the difference have content.
  - `'dragging the line between the list and the difference resizes both'`: in the default (above) arrangement, `dragLine(page, 0, 80)`. The list is 80 px taller and the difference 80 px shorter, each within 6 px.
  - `'the narrow sizes return after the pane widens and narrows again'`:
    - `dragLine(page, 0, 80)` and record the list's height;
    - zoom Changes: the list's width is 30% of the list plus the difference, within 2 points;
    - zoom out: the list's height is the recorded one, within 4 px.
  - `'the list and the difference keep their sizes after reopening'`:
    - `dragLine(page, 0, 80)`, record the list's height, wait 1000 ms and close;
    - relaunch with the same `folder` and `home`: the list's height is the recorded one, within 6 px.
  - `'the arrow keys on the line resize the list'`: focus `separator(page)` and press `ArrowDown` three times. The list is at least 10 px taller.

  In `popout.spec.ts`, add `'the line between the list and the difference drags in a popped-out Changes pane'`:
  - `const pop = await popOut(app, page, 'Changes')`, and read its `data-arrangement`;
  - drag the line 60 px along the arrangement's axis (`dy` when above, `dx` when beside);
  - the list part grows by 60 px along that axis, within 8 px.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm build && pnpm exec playwright test tests/e2e/review_pane.spec.ts && pnpm exec playwright test tests/e2e/popout.spec.ts -g "popped-out Changes pane"`
Expected: FAIL, there is no separator.

- [ ] **Step 3: Add the library**

Run: `pnpm add -D --save-exact react-resizable-panels@4.22.1`
Expected: `package.json` lists `"react-resizable-panels": "4.22.1"`.

- [ ] **Step 4: Put the divider in the pane.**
  - Write `resizable.tsx`.
  - In `ChangesPanel`, replace the Task 3 split with `ResizablePanelGroup`:
    - `orientation` is `horizontal` when beside, `vertical` when above;
    - `ResizablePanel id="list" defaultSize={String(size)} minSize={String(MIN_PART_SIZE)}`, then `ResizableHandle`, then `ResizablePanel id="difference" minSize={String(MIN_PART_SIZE)}`;
    - `size` is `readListSize(params)[arrangement]`.
  - **Remount key:** the group's `key` is the arrangement plus a counter that `api.onDidLocationChange` and `api.onDidGroupChange` bump. A remount applies that arrangement's size, and puts the library's listeners on the document the pane now lives in.
  - **Saving:** in `onLayoutChanged(layout, meta)`, act only when `meta.isUserInteraction`. Take `(meta.requestedLayout ?? layout).list`, rounded to one decimal, and call `api.updateParameters({ listSize: { ...readListSize(params), [arrangement]: value } })`. dockview then saves the layout through its `panelParameters` change.
  - **CSS:** remove the Task 3 flex-basis rule and the rule between the parts, and size the panels' contents to fill them.

- [ ] **Step 5: Run the new tests to see them pass**

Run: the command from Step 2.
Expected: PASS.

- [ ] **Step 6: Run the whole check, and look at it**

Run: `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm e2e && sh scripts/check_links_integrity.sh`
Expected: all pass, and the link check prints only `check-done`.

Then run `pnpm shots` and look at `.shots/step-3-review.png`. The Changes pane is on the right, with the list above the difference and a line between them.

- [ ] **Step 7: Tick Slice 4's second work item**, then commit.

```bash
git add package.json pnpm-lock.yaml src tests entries/usecase/blueprint/review_what_claude_changed.md
git commit -m "Resize the list against the difference, and keep the sizes per Folder"
```
