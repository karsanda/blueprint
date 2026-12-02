# The IPC channels in one shared table (#92): Implementation Plan

**Goal:** every call between Blueprint's pages and main is described once, in `src/shared/channels.ts`. Preload builds `window.blueprint` from that table, and main applies each call's audience and argument check in one place.

**Settled:**
- `CALLS` maps each page-to-main method to its channel, its kind (`invoke` or `send`), its audience (`shell`, `folder` or `any`) and a check of its arguments, which also checks how many there are. `PUSHES` maps each `on…` subscription to its channel and whether it is by tab.
- The method names come from `BlueprintApi`, so a missing or misspelt entry does not compile. `PageCalls` adds the one call preload makes itself, `listensForClose`.
- `registerIpc` holds a handler per call name, typed from `PageCalls`: a Folder call's handler gets the page's runtime deps. A refused `invoke` throws, and a refused `send` does nothing.
- Main sends pushes by name (`send('onData', tabId, data)`), typed from the subscription's callback.
- `appearance:now` stays apart: preload asks it synchronously before the page draws.
- `IpcDeps` narrows to the parts of the runtime the channels use, so tests can fake them without casts.

## Global Constraints

- No behaviour changes for Blueprint's own pages: every existing e2e test passes unchanged.
- Calls from the wrong page, or with bad arguments, are now refused on every channel. Before, only the `folders:*` channels checked their arguments.

## Tasks

1. `src/main/ipc.test.ts`: one table-driven test. For every call, its own page reaches main, another page reaches nothing, bad arguments reach nothing, and a refused `invoke` throws. It fails first.
2. `channels.ts`; `registerIpc` from the table; preload from the table; the runtime and the window send pushes by name.
3. AGENTS.md says where a new call goes.
