---
ticket: 1824
title: "router: a red acceptance is its own reason, acceptance-red, answered as
  red until a judge is declared"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.449315
  estimated: 0
  unpriced: 1
files:
  - doc/decisions/0108-a-refusal-buys-a-round.md
  - doc/reference.md
  - packages/actions/src/verify-action.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/judge-agent.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/unit/step-matrix.test.ts
  - packages/domain/src/action.ts
  - packages/domain/src/attempt-next.ts
  - packages/domain/src/failure/respond.ts
  - packages/domain/src/problems.ts
  - packages/domain/src/proposal.ts
  - packages/domain/src/wait-words.ts
  - packages/domain/src/wait.ts
  - packages/domain/unit/attempt-next.test.ts
  - packages/domain/unit/routing.test.ts
  - packages/domain/unit/wait.test.ts
  - tickets/1824/design.md
landed: 2026-12-16
domain:
  - JudgeWhen
  - AcceptanceRed
  - BuildRed
  - StoredProposal
  - judgeWhenOfTag
  - stoppedByVerify
  - decidingAction
  - StepOutcome
  - BUILT_IN_FOR
  - WHEN_ROWS
  - REFUSED_ROW
  - offerFor
  - nextOf
  - sandboxRefusedOr
  - KIND_OF_PROPOSAL
  - verifyRed
  - lastEndedBuiltByVerify
  - NamedJudgeWhen
summary: A red `verify:` now proposes its own reason, `acceptance-red` (new
  `AcceptanceRed` proposal), instead of sharing `red` with a red unit test. With
  no judge declared it is answered exactly as `red` is, buying the same fix
  round, and the `verifyRed` flag is derived from the step outcome by a shared
  `stoppedByVerify` predicate, so old logs and resumed fixers still reach the
  cases agent.
---

# #1824 router: a red acceptance is its own reason, acceptance-red, answered as red until a judge is declared

- [design.md](design.md)
