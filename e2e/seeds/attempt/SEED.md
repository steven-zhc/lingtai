---
name: attempt
description: One attempt on a ticket, as far as the sentence says — the last step that ran and passed, or the step that went red and what it said.
needs: [ticket]
params:
  project: the project's name, for example demo
  ticket: the ticket's number, the one given to the ticket seed, for example 1
  until: the last step that ran and passed (admit, prepared, implement, build or review); the next step is left begun
  red: the step that went red instead of until (build or review); the attempt stops there
  evidence: the red step's evidence, exactly as written
  worktree: the path on the admit row; left out, a long path under the environment's home
---

Run this from this directory, once per attempt, with exactly one of `--until` and `--red`:

    node make.ts --project demo --ticket 1 --until review
    node make.ts --project demo --ticket 2 --red build --evidence "build failed: 3 tests"

Each step up to the last is a `StepStarted` and a `StepEnded` whose actions were accepted. With `--until`, the next
step on the spine (`admit`, `prepared`, `implement`, `build`, `review`, `proposed`) is begun and not ended, so
`--until review` waits at `proposed`. With `--red`, that step's `StepEnded` is refused and nothing follows it.

The steps go on the `pass-` stream the ticket's `TicketClaimed` names, in one append. The command exits 2 naming
`ticket` when the ticket has no claim, and with a usage line when both or neither of `--until` and `--red` are
given. Why events are appended: no conductor function records a step on its own, so there was no earlier way to make
one; the payloads are checked by `parsePayload` before they are written. Seeds are not idempotent: a ticket whose
attempt exists fails at the append.

taken-if: node taken.ts --project {param:project} --ticket {param:ticket} --until {param:until} --red {param:red} --evidence {param:evidence} --worktree {param:worktree}
