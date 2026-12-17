---
ticket: 1825
title: "router: a judge answers acceptance-red line by line as code, cases,
  tooling or flaky, and each goes to its owner"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 14.698192
  estimated: 0
  unpriced: 7
files:
  - apps/board/src/lib/history.ts
  - apps/cli/unit/doctor.test.ts
  - apps/cli/unit/verify-machine.test.ts
  - doc/decisions/0108-a-refusal-buys-a-round.md
  - packages/actions/src/action.ts
  - packages/actions/src/verify-action.ts
  - packages/actions/unit/verify-action-flaky-rerun.test.ts
  - packages/conductor/src/attempt-steps.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/judge-agent.ts
  - packages/conductor/src/proposed-route.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/src/seed-log.ts
  - packages/conductor/unit/a-judge-answers-acceptance-red-by-line.test.ts
  - packages/conductor/unit/a-split-round-is-read-back-from-the-log.test.ts
  - packages/conductor/unit/answer-schemas.test.ts
  - packages/conductor/unit/continuation-round.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - packages/conductor/unit/seed-log.test.ts
  - packages/domain/src/answer-schemas.ts
  - packages/domain/src/attempt-next.ts
  - packages/domain/src/attempt.ts
  - packages/domain/src/events.ts
  - packages/domain/src/failure/respond.ts
  - packages/domain/src/routing.ts
  - packages/domain/src/run-codec.ts
  - packages/domain/src/verify-evidence.ts
  - packages/domain/unit/a-flaky-rerun-is-spent-where-it-is-durable.test.ts
  - packages/domain/unit/reducer-versions.json
  - packages/domain/unit/routing.test.ts
  - packages/domain/unit/verify-evidence.test.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/src/seed-loop.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/seed-loop.test.ts
  - tickets/1825/design.md
landed: 2026-12-17
domain:
  - AcceptanceRed
  - RedLine
  - Judging
  - Selected
  - SentBack
  - RerunStep
  - StepRedone
  - ActionContext
  - Spent
summary: "A judge declared for `acceptance-red` now names a cause for each
  failed line (code, cases, tooling or flaky), and the router acts on it: code
  lines go to the implementer, cases lines to the cases agent first when both
  appear, and an all-flaky answer reruns the build once per attempt. Any tooling
  line goes to a person for now, and an unreadable answer is asked again once
  before it reaches a person, never defaulted."
---

# #1825 router: a judge answers acceptance-red line by line as code, cases, tooling or flaky, and each goes to its owner

- [design.md](design.md)
