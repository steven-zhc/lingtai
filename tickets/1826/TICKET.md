---
ticket: 1826
title: "router: a tooling line is filed as a held bug and the attempt lands with
  it marked blocked"
kind: feature
mode: brief
attempts: 2
spend:
  reported: 20.203353
  estimated: 0
  unpriced: 9
files:
  - apps/board/src/lib/history.ts
  - apps/cli/unit/doctor.test.ts
  - doc/decisions/0108-a-refusal-buys-a-round.md
  - packages/actions/src/action.ts
  - packages/actions/src/verify-action.ts
  - packages/actions/unit/verify-action-blocked.test.ts
  - packages/conductor/src/attempt-steps.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/judge-agent.ts
  - packages/conductor/src/proposed-route.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/src/ticket-store.ts
  - packages/conductor/src/tooling-filing.ts
  - packages/conductor/unit/a-judge-answers-acceptance-red-by-line.test.ts
  - packages/conductor/unit/answer-schemas.test.ts
  - packages/conductor/unit/continuation-round.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - packages/conductor/unit/tooling-filing.test.ts
  - packages/domain/src/action.ts
  - packages/domain/src/answer-schemas.ts
  - packages/domain/src/attempt-next.ts
  - packages/domain/src/attempt.ts
  - packages/domain/src/blocked-line.ts
  - packages/domain/src/events.ts
  - packages/domain/src/failure/respond.ts
  - packages/domain/src/index.ts
  - packages/domain/src/pr-description.ts
  - packages/domain/src/routing.ts
  - packages/domain/src/run-codec.ts
  - packages/domain/src/verify-evidence.ts
  - packages/domain/unit/a-flaky-rerun-is-spent-where-it-is-durable.test.ts
  - packages/domain/unit/blocked-lines-are-the-attempts.test.ts
  - packages/domain/unit/pr-description-acceptance.test.ts
  - packages/domain/unit/reducer-versions.json
  - packages/domain/unit/routing.test.ts
  - packages/domain/unit/verify-evidence.test.ts
  - packages/github/src/client.ts
  - packages/github/unit/client.test.ts
  - tickets/1826/design.md
landed: 2026-12-17
domain:
  - Ticket
  - TicketStore
  - Attempt
  - Line
  - BlockedLine
  - ToolingLineBlocked
  - AcceptanceNotPassed
  - JudgeAnswer
  - Route
  - PR description
  - VerifyAction
summary: A red acceptance line the judge marks `tooling` is now filed as a held
  `bug` ticket (or commented onto an open one with the same key), and the
  attempt continues with that line recorded as blocked. When every red line is
  blocked, the `build` step reruns and `verify:` passes with the blocked lines
  listed in the PR body, instead of stopping for a person; the decision is to
  keep a real `build` run rather than skip straight to `review`, so anything
  declared after `verify:` still runs.
---

# #1826 router: a tooling line is filed as a held bug and the attempt lands with it marked blocked

- [design.md](design.md)
