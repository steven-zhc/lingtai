---
ticket: 1942
title: "docs: evals/README.md and evals/grading.md tell a developer how to run
  an eval, read its report and write a grader"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 3.072146
  estimated: 0
  unpriced: 4
files:
  - doc/README.md
  - doc/glossary.md
  - evals/README.md
  - evals/grading.md
  - tickets/1942/design.md
landed: 2027-01-01
domain:
  - evals/README.md
  - evals/grading.md
  - evals/layout
  - doc/README.md (ADR 0133 row)
  - doc/glossary.md (Words in the evals)
  - ADR 0133
  - apps/cli/src/evals/run.ts (runner, usage text)
  - apps/cli/src/evals/report.ts (report)
  - apps/cli/src/evals/store.ts
  - apps/site/src/lib/docs.ts (statuses, resolveHref)
summary: Added `evals/README.md` (running, adopting, reading reports,
  `--against`, held-out cases, storage) and `evals/grading.md` (writing cases
  and graders), written in English with the runner's Chinese strings quoted.
  Linked them from ADR 0133's row in `doc/README.md` (in the description cell,
  so the site's status regex still matches) and added Scenario, Part and Full
  run to the glossary while dropping Miss and False alarm. Pages were written
  from the runner code, not ADR 0133; the mismatches, including
  `evals/layout/results/` holding reports with no JSON, are recorded as findings
  for a follow-up ticket.
---

# #1942 docs: evals/README.md and evals/grading.md tell a developer how to run an eval, read its report and write a grader

- [design.md](design.md)
