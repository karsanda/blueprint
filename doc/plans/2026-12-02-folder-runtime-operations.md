# The Folder runtime's own operations (#94): Implementation Plan

**Goal:** the window and the app entry ask a Folder's runtime for what they want, instead of reaching into its review and its tabs' starts.

**Settled:**
- `FolderRuntime` gains `owns(startKey)`, `hook(startKey, input)` and `refreshReview()`.
- `FolderWindow` gains `hook(startKey, input)`, which gives a hook to the open Folder that owns its key, and `refreshShownReview()`. They replace `runtimeFor(startKey)`, and the hook listener and the window-focus handler in `index.ts` call them.
- `deps` stays, for the IPC channels only: they act on the Folder page's terminals, review and notifier, and wrapping each of those calls in a runtime method would only pass it through.

## Global Constraints

- No behaviour changes: every existing e2e test passes unchanged.

## Tasks

1. `window.test.ts`: the fake runtime has the new operations; tests that a hook reaches only the Folder that owns its key, and that only the shown Folder's review refreshes. They fail first.
2. `runtime.ts`, `window.ts` and `index.ts` as settled.
