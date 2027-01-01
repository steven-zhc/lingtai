---
ticket: 2013
title: "evals: a paid run of any part of layout leaves one report to read, and
  the JSON it is made from"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 5.615553
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/evals/ask.ts
  - apps/cli/src/evals/report.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/score.ts
  - apps/cli/src/evals/store.ts
  - apps/cli/unit/evals-ask.test.ts
  - apps/cli/unit/evals-layout.test.ts
  - apps/cli/unit/evals-report.test.ts
  - apps/cli/unit/evals-run.test.ts
  - apps/cli/unit/evals-score.test.ts
  - evals/adopt.ts
  - evals/define.ts
  - evals/layout/entry.ts
  - evals/layout/prompt.snapshot.md
  - evals/package.json
  - evals/unit/adopt.test.ts
  - tickets/2013/design.md
landed: 2027-01-01
domain:
  - layout eval
  - eval run
  - recording model
  - cost cap
  - eval result
  - eval report
  - adoption rule
  - held-out cases
  - prompt snapshot
summary: A paid `pnpm evals` run can now target one scenario or case of `layout`
  and saves `result.json` and `report.md` under
  `LINGTAI_HOME/evals/layout/<run>/`, with the cap counting calls still in
  flight at $0.50 each against $5. Each case runs three times and three more
  only when exactly one of the first three is wrong, a failed call is retried
  once inside a recording model, and a cap, service, or Ctrl+C stop ends the run
  as interrupted; `--held-out` and `score.ts` are removed.
---

# #2013 evals: a paid run of any part of layout leaves one report to read, and the JSON it is made from

- [design.md](design.md)
