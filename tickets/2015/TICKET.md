---
ticket: 2015
title: "evals: two runs of layout are compared, and the report says what got
  better, worse or newly wrong"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.984861
  estimated: 0
  unpriced: 2
files:
  - apps/cli/integration/evals-flow.test.ts
  - apps/cli/src/evals/ask.ts
  - apps/cli/src/evals/report.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/store.ts
  - apps/cli/unit/evals-layout.test.ts
  - apps/cli/unit/evals-report.test.ts
  - apps/cli/unit/evals-run.test.ts
  - evals/adopt.ts
  - evals/unit/adopt.test.ts
  - tickets/2015/design.md
landed: 2027-01-01
domain:
  - evals/adopt.ts
  - RunResult (store.ts)
  - Case result (store.ts)
  - live.json
  - Run comparison
  - Report (report.ts)
  - run.ts --against
summary: Layout eval runs can now be compared case by case, against the run
  named in HEAD's live.json or any other run via `--against`, with the report
  listing cases as better, worse, newly wrong, newly right, wavered, or wrong
  both times. A case whose right-or-wrong status changed is sorted by that
  change before the wavering rule, so it is never filed only as wavered; result
  format goes to 2 to record the sent prompt hash, and format 1 results are
  still read.
---

# #2015 evals: two runs of layout are compared, and the report says what got better, worse or newly wrong

- [design.md](design.md)
