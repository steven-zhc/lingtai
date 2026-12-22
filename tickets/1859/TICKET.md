---
ticket: 1859
title: "proposed: a brief ticket whose acceptance is still red lands when only a
  person is left on offer, not only after a last build"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 7.831375
  estimated: 0
  unpriced: 6
files:
  - apps/board/src/lib/history.ts
  - apps/cli/unit/doctor.test.ts
  - packages/actions/src/action.ts
  - packages/actions/src/verify-action.ts
  - packages/actions/unit/verify-action-blocked.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/proposed-route.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/unit/a-judge-answers-acceptance-red-by-line.test.ts
  - packages/conductor/unit/a-judge-rules-once-more-on-a-dispute.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - packages/domain/src/action.ts
  - packages/domain/src/attempt-next.ts
  - packages/domain/src/attempt.ts
  - packages/domain/src/events.ts
  - packages/domain/src/failure/respond.ts
  - packages/domain/src/pr-description.ts
  - packages/domain/src/routing.ts
  - packages/domain/src/run-codec.ts
  - packages/domain/unit/a-flaky-rerun-is-spent-where-it-is-durable.test.ts
  - packages/domain/unit/pr-description-acceptance.test.ts
  - packages/domain/unit/reducer-versions.json
  - packages/domain/unit/routing.test.ts
  - tickets/1859/design.md
landed: 2026-12-18
domain:
  - brief ticket
  - spec ticket
  - acceptance
  - proposed router
  - routing policy
  - offer candidate land-not-passed
  - verify action
  - build step
  - fix-lines
  - rerun-blocked
  - attempt
  - StepRedone event
  - PR body
  - AcceptanceNotPassed record
summary: A brief ticket whose acceptance is still red now lands with "acceptance
  not passed" and its red lines in the PR body, instead of stopping for a
  person, when only a person is left on offer. The landing is one more `build`
  told to land, so the record comes from the last build, and no fix round is
  spent. Spec tickets, unknown mode, and non-acceptance refusals still stop for
  a person.
---

# #1859 proposed: a brief ticket whose acceptance is still red lands when only a person is left on offer, not only after a last build

- [design.md](design.md)
