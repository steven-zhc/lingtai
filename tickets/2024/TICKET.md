---
ticket: 2024
title: "evals: a paid run says what it is about to measure before the first
  model call"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 1.209015
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/store.ts
  - apps/cli/src/evals/terminal.ts
  - apps/cli/unit/evals-run.test.ts
  - apps/cli/unit/evals-terminal.test.ts
  - tickets/2024/design.md
landed: 2027-01-01
domain:
  - evals terminal block (apps/cli/src/evals/terminal.ts, before(facts))
  - realRun (apps/cli/src/evals/run.ts)
  - "evals store helpers: RUN_NAME, MODEL_NAME, readLive, promptHashOf
    (apps/cli/src/evals/store.ts)"
  - CASES_AT_ONCE constant (apps/cli/src/evals/run.ts)
  - live.json (run in use)
  - result.json (saved run facts read for the in-use line)
  - evals-run.test.ts screen-position helper (apps/cli/unit/evals-run.test.ts)
  - evals-terminal.test.ts (apps/cli/unit/evals-terminal.test.ts)
summary: "Before the first model call of a paid `pnpm evals` run, the runner now
  prints a short Chinese block: the run's target and id, the model under test
  against production's, the prompt and its hash, the grader, the commit with a
  count of uncommitted changes (never their paths), case counts including
  held-out ones, the cap and summary reserve, and the run in use. The decision
  is that a pure `before(facts)` function in a new `terminal.ts` builds the
  lines from counts only, so held-out case names cannot reach the screen, and
  any untrusted `live.json` or saved-result value that is not a valid run id or
  model collapses to a generic line."
---

# #2024 evals: a paid run says what it is about to measure before the first model call

- [design.md](design.md)
