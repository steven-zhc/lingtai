---
ticket: 2033
title: "pr-fix for PR #2031: CI red in integration (postgres), integration (sqlite)"
kind: lingtai:pr-fix
mode: brief
attempts: 1
spend:
  reported: 1.221477
  estimated: 0
  unpriced: 1
files:
  - apps/cli/integration/evals-flow.test.ts
  - tickets/2033/design.md
landed: 2027-01-01
domain:
  - apps/cli/integration/evals-flow.test.ts
  - evals layout cases (align/a, align/b)
  - held-out eval case
  - eval run (realRun in apps/cli/src/evals/run.ts)
  - eval run results (evals/layout/results)
summary: "The integration test `evals-flow.test.ts` failed on postgres and
  sqlite because its `beforeEach` never created the folder for the held-out case
  `align/b`, so the paid run refused with exit 1 before any spend. The decision
  was to fix the test setup, not the runner: create a folder with a file for
  each case, generated from `cases`, and leave `run.ts` unchanged so a real run
  still refuses when a held-out case cannot be read."
---

# #2033 pr-fix for PR #2031: CI red in integration (postgres), integration (sqlite)

- [design.md](design.md)
