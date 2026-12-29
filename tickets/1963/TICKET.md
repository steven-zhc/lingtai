---
ticket: 1963
title: "fix(verify): a use case's second given: line uses the parent the first
  line made"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.351249
  estimated: 0
  unpriced: 1
files:
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/src/seed-loop.ts
  - packages/verify/unit/prompt-builders.test.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/seed-loop.test.ts
  - tickets/1963/design.md
landed: 2026-12-29
domain:
  - use case
  - "given: line"
  - seed
  - seed chain
  - params call
  - GivenRan
  - Seed port
  - paramsPrompt
  - lineOver
  - runSteps
  - ADR 0132 §12 (Composing)
  - "ticket #1961 UC9"
  - attempt seed
  - wait seed
summary: A use case's later `given:` line now gets the earlier `given:` lines of
  the same case that took, with the params their seed chains ran with, so the
  params call reuses a parent the first line made instead of making it again.
  The memory lives in a local of `runSteps`, so it resets per use case, and
  `paramsPrompt` gains an optional `before` argument, which keeps the first
  line's prompt unchanged; ADR 0132 §12 (Composing) is updated to match.
---

# #1963 fix(verify): a use case's second given: line uses the parent the first line made

- [design.md](design.md)
