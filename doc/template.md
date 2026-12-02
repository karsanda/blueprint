---
type: Usecase
title: Use case title
labels: [label]
System: Blueprint
Primary Actor: Developer
Supporting Actors: Actor that helps the use case reach its goal, an outside program for example. Or none
Includes: Other use case (omit if none)
Extend: Other use case (omit if none)
status: draft
---

# Use case title

**Goal.** What the primary actor gets when this succeeds, in one or two sentences.

Optional narration: an example, the trigger, or why the goal matters. Use `###` subsections such as Description or Precondition when they help.

System, actors and included use cases are named in the frontmatter only; no need to repeat them in the body.

---

## Basic Flow

The simple happy path, ending with the value delivered.

1. Developer does the first thing.
2. System responds.
3. Step N.

## Alternative Flows

- **A1. For example, the network is not available:** At step 2, what happens instead, and where the flow resumes or ends.
- **A2. Some other exceptional case:** At any step, one or two sentences. A flow can refer to another, as in "At A1, ...".

  A longer flow continues in an indented paragraph, or in its own numbered steps.

---

## Slices

| Slice | Covers | Work items done | Test cases |
| --- | --- | --- | --- |
| 1. Basic Flow | Basic Flow, A2 | 1 of 2 | 1 |
| 2. When the network is down | A1 | 0 of 0 | 0 |

### Slice 1: Basic Flow

A short description, if needed.

**Covers:** Basic Flow, A2.

**Work items:**

- [x] Task 1 ([#1](https://github.com/karsanda/blueprint/issues/1))
- [ ] Task 2

**Test cases:**

- Given a starting state, when the Developer acts, then System shows the result.

### Slice 2: When the network is down

**Covers:** A1.

---

## Known gaps

- Reference sections go here, after the slices: rules, tables, decisions, known gaps.

## Terms

- Term: a meaning used by this use case only.

## Resources

- Designs, decisions, related use cases and notes.
