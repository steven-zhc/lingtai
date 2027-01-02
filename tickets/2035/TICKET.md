---
ticket: 2035
title: "evals: a version that is as good, costs about the same and is much
  faster is worth adopting"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 0.67519
  estimated: 0
  unpriced: 1
files:
  - doc/council/2026-12-30-evals/solution.md
  - doc/decisions/0133-a-prompt-is-measured-by-evals.md
  - doc/decisions/zh/0133-a-prompt-is-measured-by-evals.md
  - evals/summary.ts
  - evals/unit/summary.test.ts
  - tickets/2035/design.md
landed: 2027-01-02
domain:
  - ADVISE prompt (evals/summary.ts)
  - summaryAsk prompt selection (evals/summary.ts)
  - decide refusals (evals/adopt.ts, unchanged)
  - summary unit test (evals/unit/summary.test.ts)
  - ADR 0133 a-prompt-is-measured-by-evals (doc/decisions, en and zh)
  - council evals solution (doc/council/2026-12-30-evals/solution.md)
summary: The advice prompt ADVISE in evals/summary.ts now says a version that is
  as good, at about the same cost and much faster is worth adopting, and that a
  small difference in time is not a reason to adopt. The same rule is stated in
  row 6 of ADR 0133 (English and Chinese) and the council evals solution doc,
  and a unit test checks the sentence appears in the advising prompt but not
  where code has decided. Code's decide logic in evals/adopt.ts is unchanged,
  and no time threshold was added.
---

# #2035 evals: a version that is as good, costs about the same and is much faster is worth adopting

- [design.md](design.md)
