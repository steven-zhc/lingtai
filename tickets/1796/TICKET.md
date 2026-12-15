---
ticket: 1796
title: "fix(cli): ceiling raise answers with a ✓/✗ verdict"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.23828
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/ceiling-raise.ts
  - apps/cli/src/verdict.ts
  - apps/cli/unit/ceiling-raise.test.ts
  - tickets/1796/design.md
landed: 2026-12-15
domain:
  - ceiling raise command
  - ceilingRaise
  - ceilingRaiseVerdict
  - Answered
  - verdict renderer
  - VERBS
  - logVerdict
  - RaiseRefusal
  - day ceiling spend
summary: "`lingtai ceiling raise` now prints its outcome as a ✓/✗ verdict line
  with an indented detail line, through the shared verdict renderer, instead of
  bare stdout lines. The command body moved into `ceilingRaiseVerdict`, which
  returns an answer, and `ceilingRaise` is a thin wrapper that logs it, so exit
  codes 0/1, the spend figures, and the domain refusal sentences are unchanged."
---

# #1796 fix(cli): ceiling raise answers with a ✓/✗ verdict

- [design.md](design.md)
