---
ticket: 1830
title: "router: a flaky line keeps its one run when the attempt resumes by
  account release or RedoStep after an answered fixer question"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 4.010756
  estimated: 0
  unpriced: 3
files:
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/unit/a-split-round-is-read-back-from-the-log.test.ts
  - packages/conductor/unit/conduct-a-resume-keeps-the-flaky-line-its-one-run.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - tickets/1830/design.md
landed: 2026-12-17
domain:
  - flakyOwed
  - acceptanceOnce
  - lineRound
  - StepStarted
  - implement visit
  - AnswerQuestions continuation
  - answered continuation
  - RedoStep resume
  - account-release resume
  - split round
  - attempt
summary: A flaky line now keeps its one run when an attempt resumes by account
  release or RedoStep after an answered fixer question. The `flakyOwed` flag
  moved from the `answered` continuation to the top level of every continuation,
  computed by `flakyOwedOf` at each resume site, and a `satisfies boolean` check
  makes typecheck fail if a site omits it. The decision was to restore the state
  at the resume sites rather than write `lineRound` on the answered visit's
  StepStarted, which would have changed the brief the resumed fixer receives.
---

# #1830 router: a flaky line keeps its one run when the attempt resumes by account release or RedoStep after an answered fixer question

- [design.md](design.md)
