---
ticket: 2014
title: "evals: `pnpm evals layout --full` runs every case on committed code and
  saves the result in the repository"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.499071
  estimated: 0
  unpriced: 2
files:
  - apps/cli/integration/evals-flow.test.ts
  - apps/cli/src/evals/ask.ts
  - apps/cli/src/evals/report.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/store.ts
  - apps/cli/unit/evals-dirty.test.ts
  - apps/cli/unit/evals-layout.test.ts
  - apps/cli/unit/evals-report.test.ts
  - apps/cli/unit/evals-run.test.ts
  - tickets/2014/design.md
landed: 2027-01-01
domain:
  - full run
  - layout eval
  - held-out case
  - ordinary case
  - run record
  - results JSON
  - results report
  - committed-code check
  - uncommitted-change refusal
  - prompt and model pair
  - RunResult
  - Halt
  - NotRun
  - RealDeps
  - FLAGS
summary: "`pnpm evals layout --full` now runs all 20 cases on committed code and
  refuses, before spending anything, a tree with uncommitted changes, naming
  each file (changes under `evals/*/results/` and `evals/*/live.json` do not
  count). It saves the result and its report in `evals/layout/results/` with a
  `LINGTAI_HOME` fallback, and refuses a second run with the same name.
  Decision: a held-out case's name appears only in its JSON entry, in `--dry`,
  and in the uncommitted-change refusal; a wrong held-out case is counted in the
  report, not named."
---

# #2014 evals: `pnpm evals layout --full` runs every case on committed code and saves the result in the repository

- [design.md](design.md)
