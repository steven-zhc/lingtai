---
ticket: 1885
title: a use-case claim no step checks is sent back to the cases agent once, and
  said when it stays unchecked
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.709753
  estimated: 0
  unpriced: 2
files:
  - packages/actions/src/acceptance-action.ts
  - packages/actions/src/case-review.ts
  - packages/actions/src/index.ts
  - packages/actions/unit/acceptance-coverage.test.ts
  - packages/conductor/src/keep-port.ts
  - packages/conductor/unit/answer-schemas.test.ts
  - packages/domain/src/answer-schemas.ts
  - packages/domain/src/index.ts
  - packages/domain/src/use-cases.ts
  - tickets/1885/design.md
landed: 2026-12-20
domain:
  - acceptance action
  - use case
  - cases
  - coverage check
  - refusal
  - answer schema
  - evidence
summary: "Before cases are committed, a new coverage check (a second small-model
  call beside the form check) lists each use-case claim and the steps that check
  it. A claim no step checks is sent back to the cases agent once, when the form
  check has not already used that send-back, and any still uncovered is
  committed and named in the action's evidence. Decision: coverage never fails
  the cases or discards an edit that passed the form check; a person's answer
  path only reports."
---

# #1885 a use-case claim no step checks is sent back to the cases agent once, and said when it stays unchecked

- [design.md](design.md)
