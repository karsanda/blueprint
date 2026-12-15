---
type: Collection
title: Use Cases
description: Every Blueprint use case, grouped by label, with the MVP build order
---

# Use cases

Every use case lives in [blueprint/](blueprint) for the [Blueprint](../system/blueprint.md) System. Each one carries `labels` in its frontmatter; this index groups them by label.

- [Actors](../actors/index.md)
- [Diagram](#diagram): every use case and its actors, below
- [Glossary](../domain/glossary.md)
- [Agent guide](../../../AGENTS.md)

---

## Diagram

Every use case that is not retired, the actors in each, and the System boundary. The entries are the source; the diagram only shows how they fit together.

```mermaid
flowchart LR
  Developer[Developer]
  subgraph Blueprint
    Talk([Talk to Claude in a pane])
    Several([Run several Claude sessions])
    Know([Know when Claude needs me])
    Shell([Run commands in a shell pane])
    Arrange([Arrange my panes])
    Review([Review what Claude changed])
    Folders([Work on several Folders])
    Theme([Choose the colour theme])
    Keys([Look up the keys])
    Size([Choose the text size])
    About([Check which versions I run])
    Find([Find text in a terminal])
    Act([Act on a changed file])
    Palette([Do an action by its name])
  end
  ClaudeCode[Claude Code]
  OS[Operating system]
  Git[Git]
  Developer --> Talk & Several & Know & Shell & Arrange & Review & Folders & Theme & Keys & Size & About & Find & Act & Palette
  Several -. include .-> Talk
  Act -. extend .-> Review
  Talk & Several & Know & Folders & About --- ClaudeCode
  Know & Shell & Folders & Theme & About --- OS
  Review --- Git
  Act --- OS
```

---

## claude

| Use case | Goal | Slices | Work items done | Status |
| --- | --- | --- | --- | --- |
| [Talk to Claude in a pane](blueprint/talk_to_claude_in_a_pane.md) | The Developer works with the real Claude Code inside Blueprint, without a separate terminal. | 5 | 12 of 12 | draft |
| [Know when Claude needs me](blueprint/know_when_claude_needs_me.md) | The Developer learns at once when a Claude session waits for them. | 6 | 15 of 15 | draft |
| [Run several Claude sessions](blueprint/run_several_claude_sessions.md) | The Developer runs more than one Claude session at once and can tell their work apart. | 4 | 9 of 9 | draft |
| [Give a session its own working copy](blueprint/give_a_session_its_own_working_copy.md) | The Developer runs a second Claude session without its changes mixing with the first's. | 3 | 0 of 13 | retired |

## shell

| Use case | Goal | Slices | Work items done | Status |
| --- | --- | --- | --- | --- |
| [Run commands in a shell pane](blueprint/run_commands_in_a_shell_pane.md) | The Developer runs commands in the Folder without leaving Blueprint. | 2 | 7 of 7 | draft |

## review

| Use case | Goal | Slices | Work items done | Status |
| --- | --- | --- | --- | --- |
| [Review what Claude changed](blueprint/review_what_claude_changed.md) | The Developer sees which files Claude changed in a turn and how, without opening an editor. | 6 | 14 of 14 | draft |
| [Act on a changed file](blueprint/act_on_a_changed_file.md) | The Developer takes a Change from the list to their editor, their file manager or a prompt, without looking for the file. | 1 | 2 of 2 | draft |

## workspace

| Use case | Goal | Slices | Work items done | Status |
| --- | --- | --- | --- | --- |
| [Arrange my panes](blueprint/arrange_my_panes.md) | The Developer shapes the window to the task at hand and finds it the same way next time. | 5 | 11 of 11 | draft |
| [Work on several Folders](blueprint/work_on_several_folders.md) | The Developer keeps several Folders open in one window and switches between them. | 4 | 11 of 11 | draft |
| [Choose the colour theme](blueprint/choose_the_colour_theme.md) | The Developer picks the colours Blueprint draws in. | 2 | 4 of 4 | draft |
| [Choose the text size](blueprint/choose_the_text_size.md) | The Developer reads Blueprint at a size that suits their eyes and their screen. | 1 | 2 of 2 | draft |
| [Check which versions I run](blueprint/check_which_versions_i_run.md) | The Developer sees which Blueprint and Claude Code they run. | 2 | 2 of 2 | draft |
| [Look up the keys](blueprint/look_up_the_keys.md) | The Developer finds the key for what they want to do without leaving Blueprint. | 2 | 3 of 3 | draft |
| [Find text in a terminal](blueprint/find_text_in_a_terminal.md) | The Developer finds earlier text in a Claude session or a shell without reading back through it. | 1 | 3 of 3 | draft |
| [Do an action by its name](blueprint/do_an_action_by_its_name.md) | The Developer does what they want by typing its name, without knowing its key or where its button is. | 1 | 3 of 3 | draft |

## usecase

| Use case | Goal | Slices | Work items done | Status |
| --- | --- | --- | --- | --- |
| [Give Claude a use case as context](blueprint/give_claude_a_use_case.md) | The Developer grounds a Claude session in a use case from the Folder. | 2 | 0 of 3 | retired |

---

## MVP build order

The MVP was the six use cases below, built slice by slice in this order. All of it is built; later slices are built as their use cases need them.

1. [Talk to Claude in a pane](blueprint/talk_to_claude_in_a_pane.md), Slice 1, and [Run commands in a shell pane](blueprint/run_commands_in_a_shell_pane.md), Slice 1, inside the tiled layout from [Arrange my panes](blueprint/arrange_my_panes.md), Slice 1
2. [Know when Claude needs me](blueprint/know_when_claude_needs_me.md), Slice 1
3. [Review what Claude changed](blueprint/review_what_claude_changed.md), Slices 1 and 2
4. [Arrange my panes](blueprint/arrange_my_panes.md), Slice 2
5. [Run several Claude sessions](blueprint/run_several_claude_sessions.md), Slices 1 and 2
6. [Talk to Claude in a pane](blueprint/talk_to_claude_in_a_pane.md), Slice 2
7. [Run commands in a shell pane](blueprint/run_commands_in_a_shell_pane.md), Slice 2
8. [Arrange my panes](blueprint/arrange_my_panes.md), Slice 3
