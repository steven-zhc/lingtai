---
ticket: 2005
title: "pr: the body lists each acceptance line that could not be tested, with
  its reason"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.513786
  estimated: 0
  unpriced: 1
files:
  - packages/actions/src/verify-action.ts
  - packages/actions/unit/verify-action-not-tested.test.ts
  - packages/domain/src/acceptance-spend.ts
  - packages/domain/src/action.ts
  - packages/domain/src/pr-description.ts
  - packages/domain/unit/pr-description-acceptance.test.ts
  - tickets/2005/design.md
landed: 2026-12-30
domain:
  - AcceptanceNotPassed
  - AcceptanceUseCase (untested lines)
  - VerifyStepRead (notTested)
  - verify-action (notPassed / passed / blockedPass)
  - acceptanceSection (PR description)
  - hasAcceptanceResults (acceptance-spend)
  - StepEnded outcome record (events)
  - "Ticket #2005 design note"
  - "Ticket #2001 untested step"
summary: "The PR body now lists each acceptance line that could not be tested,
  with its reason, so a merger no longer takes the acceptance for whole. A run
  that passed with untested lines records `why: 'untested'` with those lines,
  and sets `nothingTested` when every check was untested. Blocked lines in the
  same run stay under `blocked`, old events still read, and escaping matches
  blocked lines. The design also changes `hasAcceptanceResults` so untested
  attempts keep their results directory."
---

# #2005 pr: the body lists each acceptance line that could not be tested, with its reason

- [design.md](design.md)
