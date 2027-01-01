---
ticket: 2025
title: "evals: a paid run shows that it is working: a loading line while it
  waits, and a line for each finished case"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.539677
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/evals/report.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/terminal.ts
  - apps/cli/unit/evals-run.test.ts
  - packages/env/unit/prefix.test.ts
  - tickets/2025/design.md
landed: 2027-01-01
domain:
  - evalsMain
  - EvalsDeps
  - progress holder (begin/set/end)
  - free check wait
  - exam wait
  - summary wait
  - finished-case line
  - held-out case line
  - movingLineAllowed
  - tracked spinner factory
  - secondPress
  - Spinner
  - oraSpinner
  - terminal.ts line builders
  - runsOf
  - caseRight
  - evals-run.test.ts
  - evals-not-in-cli.test.ts
summary: A paid `pnpm evals` run now shows progress through all three waits
  (free check, exam, summary). Each wait prints a plain line through `deps.out`,
  and on an eligible terminal a moving line runs through the existing
  `oraSpinner`. The spinner is an optional factory that the entry fills only
  when stdout is a TTY, colour is allowed, and `CI` is unset. Each finished case
  prints one line with its number, and a held-out case gets identical text apart
  from that number, so no name, result, or time is shown. The waits do not
  overlap, and the second Ctrl+C clears the active moving line before
  `process.exit(130)`.
---

# #2025 evals: a paid run shows that it is working: a loading line while it waits, and a line for each finished case

- [design.md](design.md)
