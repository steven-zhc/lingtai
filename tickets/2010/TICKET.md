---
ticket: 2010
title: "evals: a failed measurement stops the layout eval and is never graded"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.424786
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/evals/layout.ts
  - apps/cli/unit/evals-layout.test.ts
  - tickets/2010/design.md
landed: 2027-01-01
domain:
  - Recording
  - Page
  - Browser
  - runCase
  - stopOf
  - layout eval
  - Case
  - Run
  - Step
  - ADR 0133
summary: "A failed `seen`, `window` or `unstyled` read in the layout eval now
  stops the run with `STOP <case>: <why>` and exit 1, with no score and nothing
  written under `results/`, for both `--dry` and paid runs. The wrapper records
  the first measurement failure per case run in `Recording.broken` inside
  `runCase`, so a later clean retry cannot clear it. `stopOf` checks it after
  the run-ended check and before the step checks, so Ctrl+C and the cost cap
  behave as before."
---

# #2010 evals: a failed measurement stops the layout eval and is never graded

- [design.md](design.md)
