---
ticket: 1919
title: "conductor: a rerun a judge's flaky or tooling ruling bought runs the
  cases again, not the checks already green on that commit"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 6.435128
  estimated: 0
  unpriced: 6
files:
  - apps/cli/unit/doctor.test.ts
  - doc/decisions/0108-a-refusal-buys-a-round.md
  - packages/actions/src/action.ts
  - packages/actions/unit/pipeline-carried.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/unit/a-judge-rules-once-more-on-a-dispute.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - packages/domain/src/attempt.ts
  - packages/domain/src/events.ts
  - packages/domain/src/run-codec.ts
  - packages/domain/unit/a-flaky-rerun-is-spent-where-it-is-durable.test.ts
  - packages/domain/unit/reducer-versions.json
  - tickets/1919/design.md
landed: 2026-12-20
domain:
  - build step
  - verify action
  - run check
  - acceptance judge ruling
  - RerunStep
  - redoStep
  - StepRedone
  - StepEnded
  - StepOutcome
  - AttemptState
  - PipelineOptions
  - carried result
  - kept result
  - Reaching
  - lastVisit
  - resetToHead
  - run-codec
  - ADR 0108 §25
summary: A conductor rerun of `build` after an acceptance `flaky` or `tooling`
  ruling (`acceptance-flaky`, `acceptance-blocked`) now runs only the step's
  `verify:` actions. Each `run:` check that already passed on the same head in
  the redone visit is carried over as passed, with its original sha and evidence
  saying it was carried. If the head has moved, nothing is carried and the whole
  step runs as before. The carried list is recorded on `StepRedone` so recovery
  reads it from the log, and every other redo cause still redoes the whole step.
---

# #1919 conductor: a rerun a judge's flaky or tooling ruling bought runs the cases again, not the checks already green on that commit

- [design.md](design.md)
