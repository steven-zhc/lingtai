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
  results?: yes, to give the attempt acceptance results to open (four use cases, one green, one red at a check, one red at a seed step, and Marks, red, whose pictures carry marks); left out, none
  rounds?: yes, beside results, to give the attempt three acceptance rounds (verify/0-1, 1-1 and 2-1) rather than one; refused without results
run: node make.ts --project "$project" --ticket "$ticket" --until "$until" --red "$red" --evidence "$evidence" --worktree "$worktree" --results "$results" --rounds "$rounds"
taken-if: node taken.ts --project "$project" --ticket "$ticket" --until "$until" --red "$red" --evidence "$evidence" --worktree "$worktree" --results "$results" --rounds "$rounds"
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

`results: yes` does three things for the seeded attempt. It writes `<home>/runs/<project>/<runId>/verify/0-1/allure-results/`
from the committed `fixture/` (Allure's `*-result.json` files and the real `*-attachment.png` they name) and `verify/0-1/commit`
holding the attempt's head, built beside the directory and renamed in before the events are appended, so a failed copy leaves neither; it adds a `verify` action to the `build` step's outcome (accepted, or refused under `--red build`),
which is what makes the board draw the Use cases chip and read the results as this commit's, not stale; and `taken-if:` checks
both, the disk by every fixture file and the `commit` file. `results: yes` needs an attempt that reaches build (`--until build` or later, or `--red`): `--until implement` is refused, and `taken-if:` says no for it. With `--until review` the ticket is not waiting on a person, so its page opens on Use cases; with `--red build` it is
blocked, so it opens on the attempt and Use cases is one click away. Without `results` there is no chip. The fixture's four use
cases: one green; one red at a `check:` (the step's message is what it read, and two steps after it are not reached); one red
at a `given:` that failed, which carries a screenshot that is blank and that the page never draws; and *Marks* (#1999), red, with five steps after its seed, each picture 640 × 400 as its marks file says: a passed `do:` with its `before` picture and marks, a failed layout check (two boxes, `left` edges 6 px apart), a failed value (expected and found), a passed check (green), and a check whose element was not found (a sentence, no boxes). Its marks are the `*-attachment.json` files beside the results.

`rounds: yes` (beside `results: yes`) writes `verify/0-1/`, `1-1/` and `2-1/`, each with a `commit` holding the attempt's head, built under
one partial directory and published by one rename of `verify/`. `2-1` is the `results` fixture, its first three use cases retitled (`fixture-rounds/2-1`); without `rounds` they keep their own titles. The fourth, *Marks*, is not retitled and is in `2-1` only, so it has no square in `0-1` or `1-1`. `0-1` holds `*-result.json` only: the
first use case red, the second green, the third not written yet. `1-1` holds the third use case written above the others, so the first
two sit on later lines, the first green and the second broken (could not run). So the use cases read: the first red, green, green;
the second green, hollow, red; the third hollow, green, red; *Marks* hollow, hollow, red. The log's one `verify` action is round 0's, with `onSha` the head, and round 0's `commit` holds the head, so it is drawn solid;
change or remove round 0's `commit` and it is dashed. Round 1 has no `verify` action in the log, so it is never dashed. The use cases are titled "Red then green" (the first), "Broken once" (the second) and "Added later" (the third); a case quotes these, and checks the squares on `/p/<project>/ticket/<ticket>/use-cases`, for example `/p/demo/ticket/1/use-cases`. Without `rounds`, `results: yes` writes `0-1` alone, as before. `taken-if:` checks all three directories.

Lingtai calls `run:` and `taken-if:` with the params as environment variables and reads the last line each prints to
stdout, one JSON object: `run:` answers `{"made": true, "message": …}`, `taken-if:` answers `{"taken": true|false,
"message": …}`, and either answers `{"is_error": true, "message": …}` when it could not do what it was asked.
