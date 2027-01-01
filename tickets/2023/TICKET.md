---
ticket: 2023
title: "evals: the report of a full run says what the summary cost, and the total"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.81571
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/evals/report.ts
  - apps/cli/unit/evals-report.test.ts
  - tickets/2023/design.md
landed: 2027-01-01
domain:
  - RunResult
  - Advice
  - cost.pricedUsd
  - evals report 花费 line
  - usd
  - secs
  - report heading advice guard
summary: The full-run `花费` line in the evals report now gives the total, the
  exam's cost and the summary's cost, and says which figure covers only the
  priced part when a call had no price. A pure exported function in
  `apps/cli/src/evals/report.ts` builds that text from the run result, and the
  summary's cost stays out of `cost.pricedUsd`, so two runs still compare on the
  same basis.
---

# #2023 evals: the report of a full run says what the summary cost, and the total

- [design.md](design.md)
