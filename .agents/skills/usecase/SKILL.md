---
name: usecase
description: Add, change, rename, relabel or retire a Blueprint use case entry in doc/entries/usecase/blueprint/, including its flows, slices, work items, test cases and terms, and add or change shared glossary terms in doc/entries/domain/glossary.md. Use when the user says things like "add usecase", "new use case", "add a slice", "add test cases", "update the flow", "rename/retire a use case", "move to label X" or "add a term".
---

# Use case entries

A use case is all the ways one actor achieves one goal, told without code. Shared layout and the link check are in `AGENTS.md`. Concepts are in `doc/guides.md`. Adapted from the team's `vidio-usecase` repository.

## What to update

Update every file marked in the row, in the same change.

| Change | Use case file | `doc/entries/usecase/index.md` | `doc/entries/domain/glossary.md` | Mermaid diagram in `doc/entries/usecase/index.md` |
| --- | --- | --- | --- | --- |
| Add a use case | create | add a row | if a shared term is new | add it and its actor lines |
| Rename a use case | `git mv`, update `title`, the `#` heading and every link to it | update the row | no | update its label and link |
| Change its labels | edit `labels` | move the row | no | no |
| Change its actors, `Includes` or `Extend` | edit the frontmatter | no | no | update its lines |
| Retire a use case | set `status: retired`, add the `> **Retired.**` note | keep the row, set its status to retired | no | remove it |
| Add or change a shared term | link to the glossary | no | yes | no |

If the primary actor has no file in `doc/entries/actors/`, use the `actor` skill to add it first. If the change moves something across the System boundary, use the `actor` skill for `doc/entries/system/blueprint.md`.

## Add a use case

1. Search first: `rg -i '<keyword>' doc/entries/usecase`. If a use case with the same actor and goal exists, extend it and stop.
2. Pick the primary actor: the person who wants the goal. Pick the labels.
3. Copy `doc/template.md` to `doc/entries/usecase/blueprint/<slug>.md`. The slug is a verb phrase from the actor's side, e.g. `review_what_claude_changed`.
4. Frontmatter, in this order: `type: Usecase`, `title`, `labels`, `System: Blueprint`, `Primary Actor`, `Supporting Actors` (or `none`), `Includes` and `Extend` only when used, `status: draft`. Use plain names; do not repeat them as links in the body.
5. Body, in this order, with a `---` rule before `## Basic Flow`, before `## Slices` and before the reference sections:
   - `# <title>`, the same as the frontmatter `title`.
   - `**Goal.**` and the goal sentence: what the primary actor gets when this succeeds. Optional description, trigger or preconditions as `###` subsections. A retired use case adds `> **Retired.** <why>`.
   - `## Basic Flow`: numbered steps ending with the value delivered.
   - `## Alternative Flows`: one bullet per alternative, `- **A<n>. <condition>:** At step <n>, ...`. Say which basic step it branches from. A longer flow continues in an indented paragraph or numbered steps. Refer to a flow by its id, such as A3.
   - `## Slices`: first a table with one row per slice: `| Slice | Covers | Work items done | Test cases |`, counts kept current. Then one `### Slice <n>: <name>` per slice: a delivery unit with real value to the actor. It holds `**Covers:**` (which flows), `**Work items:**` (checkbox list, linked to tracker issues when known) and `**Test cases:**` (Given / when / then lines). Leave a blank line after each label.
   - Optional reference sections: rules, tables, decisions, known gaps.
   - `## Terms`, then `## Resources` (designs, decisions, related use cases, notes).
6. Add a row to the label's table in `doc/entries/usecase/index.md`: the linked title, the goal in one short sentence, slices, work items done and status. Keep those counts current when slices change. Add the use case and its actor lines to the Mermaid diagram in the same file.
7. Check terms with the glossary rules below.
8. Run `task check`.

## Include and extend

- `Includes`: a part shared with other use cases, or a part complex enough to be its own use case. The including flow names it in a step.
- `Extend`: adds behavior to another use case under a condition. The extended use case still works if the extension is removed.

## Writing rules

- Write in English.
- One idea per sentence. 20 words at most. Active voice. Present tense.
- Every step names its actor: Developer, Claude Code, Git, Operating system, or System. Blueprint's window, panes and background work are System.
- No code and no mechanism. No file paths, class, function, event, flag, protocol or library names. Do not name components: Electron, React, xterm.js, node-pty, dockview and hooks are all "System".
- Detail that needs code goes to a notes file under `doc/entries/domain/<topic>/`, linked from Resources.
- Blueprint runs on Linux first. If another platform is added, an actor-visible difference becomes an alternative flow named after the platform; a mechanism-only difference goes to the notes.
- Limits: 10 basic steps, 8 alternative flows, 6 test cases, 5 terms.

## Glossary rules

1. Before you define a term, search `doc/entries/domain/glossary.md`.
2. If the term is there, do not define it again. Use the same word with the same meaning.
3. If two or more use cases use the term, it goes in the glossary. Keep the table alphabetical. One row per term, one meaning per term.
4. If only one use case uses the term, it goes in that use case's `## Terms`.
5. When a term moves to the glossary, delete its definition from each use case's `## Terms`.
6. Never use two words for one thing, or one word for two things.
7. Actors are not glossary terms. They live in `doc/entries/actors/`.

## Done

- [ ] Every file in the table row is updated.
- [ ] No term is defined in two places.
- [ ] No `[[wikilinks]]`, no code names.
- [ ] Each changed use case's slice table matches its slices: covers, work items done and test case counts.
- [ ] `task check` prints only `check-done`.
- [ ] The report lists each changed file.
