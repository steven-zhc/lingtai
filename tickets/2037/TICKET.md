---
ticket: 2037
title: "evals: a paid run says why each wrong case went wrong and what to
  change, put together by problem"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.783779
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/evals/ask.ts
  - apps/cli/src/evals/feedback.ts
  - apps/cli/src/evals/report.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/store.ts
  - apps/cli/src/evals/terminal.ts
  - apps/cli/src/verify.ts
  - apps/cli/unit/evals-ask.test.ts
  - apps/cli/unit/evals-report.test.ts
  - apps/cli/unit/evals-run.test.ts
  - apps/cli/unit/evals-terminal.test.ts
  - doc/council/2026-12-30-evals/solution.md
  - doc/decisions/0133-a-prompt-is-measured-by-evals.md
  - doc/decisions/zh/0133-a-prompt-is-measured-by-evals.md
  - evals/README.md
  - evals/feedback.ts
  - evals/grading.md
  - evals/package.json
  - evals/unit/feedback.test.ts
  - tickets/2037/design.md
landed: 2027-01-02
domain:
  - eval run
  - ordinary case
  - held-out case
  - case feedback
  - feedback group
  - result (result.json)
  - report
  - cost ledger
  - summary
  - cap
summary: A paid eval run now asks a model, after the summary, why each wrong
  ordinary case went wrong and what to change, then shows those answers in the
  report grouped by problem, marked as a guess. Held-out cases never reach this
  step, and its answers change no grade, comparison, advice or exit code; it has
  its own $0.50 share of the $5 cap.
---

# #2037 evals: a paid run says why each wrong case went wrong and what to change, put together by problem

- [design.md](design.md)
