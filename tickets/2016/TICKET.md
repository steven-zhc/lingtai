---
ticket: 2016
title: "evals: a full run of layout ends with advice, ruled by code and
  explained by one agent"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 4.352479
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/evals/ask.ts
  - apps/cli/src/evals/report.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/store.ts
  - apps/cli/unit/evals-ask.test.ts
  - apps/cli/unit/evals-report.test.ts
  - apps/cli/unit/evals-run.test.ts
  - apps/cli/unit/evals-summary-launch.test.ts
  - evals/adopt.ts
  - evals/package.json
  - evals/summary.ts
  - evals/unit/adopt.test.ts
  - evals/unit/summary.test.ts
  - tickets/2016/design.md
landed: 2027-01-01
domain:
  - decide (evals/adopt.ts)
  - RULES (evals/adopt.ts)
  - summary (evals/summary.ts)
  - summaryRuntime / SUMMARY_ENV (apps/cli/src/evals/run.ts)
  - ledger cap and SUMMARY_ASIDE_USD (apps/cli/src/evals/ask.ts)
  - report opening lines (apps/cli/src/evals/report.ts)
  - RunResult.advice (apps/cli/src/evals/store.ts)
summary: A full `layout` eval run now ends with an adoption recommendation (建议采用
  / 不建议采用 / 没法判断) and a reason. Code's pure `decide` rule in `evals/adopt.ts`
  settles every case its six rows cover, and a tool-free `claude-sonnet-5-6`
  call, with its own two attempts and $1.00 of the cap reserved before the exam
  starts, writes the reason and decides only in the rows that code leaves open.
---

# #2016 evals: a full run of layout ends with advice, ruled by code and explained by one agent

- [design.md](design.md)
