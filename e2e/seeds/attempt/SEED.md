---
name: attempt
description: One attempt on a ticket, as far as the sentence says — the last step that ran and passed, or the step that went red and what it said.
needs: [ticket]
one-of: [until, red]
params:
  project: the project's name, for example demo
  ticket: the ticket's number, the one given to the ticket seed, for example 1
  until: the last step that ran and passed (admit, prepared, implement, build or review); the next step is left begun
  red: the step that went red instead of until (build or review); the attempt stops there
  evidence?: the red step's evidence, exactly as written
  worktree?: the path on the admit row; left out, a long path under the environment's home
run: node make.ts --project "$project" --ticket "$ticket" --until "$until" --red "$red" --evidence "$evidence" --worktree "$worktree"
taken-if: node taken.ts --project "$project" --ticket "$ticket" --until "$until" --red "$red" --evidence "$evidence" --worktree "$worktree"
---

`run:` is `node make.ts --project "$project" --ticket "$ticket" --until "$until" --red "$red" --evidence "$evidence"
--worktree "$worktree"`, run from this directory once per attempt, with exactly one of `until` and `red` set (the
other is empty, and an empty flag is absent). Each step up to the last is a `StepStarted` and a `StepEnded` whose actions were accepted. With `--until`, the next
step on the spine (`admit`, `prepared`, `implement`, `build`, `review`, `proposed`) is begun and not ended, so
`--until review` waits at `proposed`. With `--red`, that step's `StepEnded` is refused and nothing follows it.

The steps go on the `pass-` stream the ticket's `TicketClaimed` names, in one append. The command answers `is_error` naming the
`ticket` seed to run first when the ticket has no claim, and with a usage line when both or neither of `until` and `red` are
given. Why events are appended: no conductor function records a step on its own, so there was no earlier way to make
one; the payloads are checked by `parsePayload` before they are written. Seeds are not idempotent: a ticket whose
attempt exists fails at the append.

Lingtai calls `run:` and `taken-if:` with the params as environment variables and reads the last line each prints to
stdout, one JSON object: `run:` answers `{"made": true, "message": …}`, `taken-if:` answers `{"taken": true|false,
"message": …}`, and either answers `{"is_error": true, "message": …}` when it could not do what it was asked.
