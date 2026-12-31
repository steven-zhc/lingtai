---
ticket: 1996
title: "evals: a developer runs the layout eval on the real model and gets a
  summary of misses and false alarms"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.551658
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/evals/layout.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/score.ts
  - apps/cli/unit/evals-layout.test.ts
  - apps/cli/unit/evals-score.test.ts
  - tickets/1996/design.md
landed: 2026-12-30
domain:
  - layout eval
  - layout case
  - eval runner
  - score (grade of a case, verdict of a set)
  - model port (runtimeModel)
  - budget ledger
  - layout summary
  - prompt snapshot
  - ability layout (falseAlarms, measured, promptId)
  - run folder
summary: "`pnpm evals layout` now runs each case's step three times on the
  production model, with `--held-out` and `--model` flags, and writes a markdown
  summary of misses, false alarms, unfound and wrong elements, and cost under
  `evals/layout/results/`. A case is right only when all three runs are, a case
  whose wrong runs are all false alarms counts against the list's `falseAlarms`
  limit, and a $5 run cap or a $0.30 single-call cap stops the run as
  incomplete."
---

# #1996 evals: a developer runs the layout eval on the real model and gets a summary of misses and false alarms

- [design.md](design.md)
