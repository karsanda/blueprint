# One module for a tab's starts (#90): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** starting, stopping and routing hooks for a tab's program live in one module per Folder, `TabStarts` in `src/main/terminal/starts.ts`, instead of across `ipc.ts`, `index.ts`, `window.ts` and the status relay.

**Settled:**
- `TabStarts` has four operations: `start(request)`, `stop(tabId)`, `hook(startKey, input)` and `owns(startKey)`, plus `close()`. It holds the one map between tabs and their current start key.
- The status relay drops its own start-key map. It takes hooks by tab and forgets a tab's transcript when told; `TabStarts` makes it and is its only caller.
- The review keeps its sessions keyed by start key. They hold the session's base and touched paths, which are the review's own; its interface stays as it is.
- The IPC handlers `terminal:start` and `terminal:stop` and the hook listener in `index.ts` hand straight to `TabStarts`. `IpcDeps` loses `relay`, `sendConversation`, `hookSettingsFor` and `hookUrlFor`, and gains `starts`. Giving the runtime its own operations is left to #94.

## Global Constraints

- No behaviour changes: every existing e2e test passes unchanged.
- The order of a hook stays: the status first, then the review, whose reply may wait for a snapshot.
- A tab closed while its review session starts spawns nothing, and its review session ends.

## Tasks

1. Vitest tests for `TabStarts` at its interface, with a real `TerminalManager` running a fake `claude`, a real `ReviewService` on git in a temp dir, and fake hook inputs. They fail first.
2. `TabStarts`, built from `startTerminal` and the `terminal:stop` handler; the relay keyed by tab, and its tests moved to that.
3. `runtime.ts`, `ipc.ts`, `index.ts` and `window.ts` use it; `window.test.ts`'s fake runtime follows.
4. Notes: the Claude sessions notes say where a start lives.
