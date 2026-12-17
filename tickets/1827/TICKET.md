---
ticket: 1827
title: "router: an agent disputing its acceptance line is implementer-disagrees
  or cases-disagrees, and the judge rules once more"
kind: feature
mode: brief
attempts: 2
spend:
  reported: 14.505067
  estimated: 0
  unpriced: 7
files:
  - apps/cli/unit/doctor.test.ts
  - doc/decisions/0108-a-refusal-buys-a-round.md
  - doc/reference.md
  - packages/actions/src/acceptance-action.ts
  - packages/actions/src/action.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/conductor/src/attempt-steps.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/fix.ts
  - packages/conductor/src/judge-agent.ts
  - packages/conductor/src/proposed-route.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/unit/a-judge-rules-once-more-on-a-dispute.test.ts
  - packages/conductor/unit/continuation-round.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - packages/conductor/unit/step-matrix.test.ts
  - packages/domain/src/action.ts
  - packages/domain/src/attempt-next.ts
  - packages/domain/src/attempt.ts
  - packages/domain/src/events.ts
  - packages/domain/src/failure/respond.ts
  - packages/domain/src/implement-outcome.ts
  - packages/domain/src/problems.ts
  - packages/domain/src/proposal.ts
  - packages/domain/src/run-codec.ts
  - packages/domain/src/verify-evidence.ts
  - packages/domain/src/wait-words.ts
  - packages/domain/src/wait.ts
  - packages/domain/unit/an-agent-disputes-its-acceptance-line.test.ts
  - packages/domain/unit/implement-outcome.test.ts
  - packages/domain/unit/reducer-versions.json
  - packages/domain/unit/wait.test.ts
  - packages/recipe/src/recipe.ts
  - packages/recipe/unit/plugin.test.ts
  - tickets/1827/design.md
landed: 2026-12-17
domain:
  - Proposal
  - JudgeWhen
  - StepOutcome
  - Spent
  - Route
  - RedLine
  - AcceptanceRed
  - Attempt
summary: "An implementer or cases agent that disputes a line it was not the
  owner of, after an acceptance red, now proposes `implementer-disagrees` or
  `cases-disagrees` instead of the single `fixer-disagrees`. The same
  `acceptance-red` judge rules once more with the objection, and a line disputed
  again after that second ruling goes to a person. The decision: a failing
  line's identity is its use case and sentence (`redLineKey`), never its line
  number, so identical lines share one re-ruling, and the spent count is folded
  from the log so a restart cannot buy another ruling."
---

# #1827 router: an agent disputing its acceptance line is implementer-disagrees or cases-disagrees, and the judge rules once more

- [design.md](design.md)
