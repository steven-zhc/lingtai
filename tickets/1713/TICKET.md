---
ticket: 1713
title: "feature(acceptance): a small model checks every step of the cases is one
  the runner can do before they are committed"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.3719
  estimated: 0
  unpriced: 3
files:
  - packages/actions/src/acceptance-action.ts
  - packages/actions/src/index.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/unit/answer-schemas.test.ts
  - packages/conductor/unit/step-matrix.test.ts
  - packages/domain/src/answer-schemas.ts
  - packages/recipe/src/settings.ts
  - packages/recipe/src/verify-block.ts
  - packages/recipe/unit/verify-block.test.ts
  - packages/verify/src/cases.ts
  - packages/verify/src/index.ts
  - tickets/1713/design.md
landed: 2026-12-12
domain:
  - acceptance action (makeAcceptanceAction)
  - acceptance cases
  - cases parser (parseCases / parseStep)
  - step table (ADR 0132 §2)
  - model port with outputSchema
  - answer schema (ANSWER_SCHEMAS)
  - verify.checkModel recipe key
  - verify block (recipe)
  - verifyOf defaults (settings)
  - AcceptancePortDeps / AcceptanceActionDeps
  - conductor wiring (conduct.ts)
  - run spend (RunSpent)
  - unreadable outcome / fix-round policy (step-outcome)
  - ADR 0132 §7 check
summary: Before acceptance cases are committed, a small model
  (`verify.checkModel`, default `haiku`) checks each step against the runner's
  step table and names any step the runner cannot do. A refusal sends the cases
  back to the cases agent once; a second refusal fails the action as an
  environment failure with no fix round. A check that errors, times out, or
  answers out of schema is skipped and the parsed cases are kept.
---

# #1713 feature(acceptance): a small model checks every step of the cases is one the runner can do before they are committed

- [design.md](design.md)
