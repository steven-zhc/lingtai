---
ticket: 1820
title: "acceptance: every step is a sentence, translated once by the form check
  into cases.steps.json, which the runner runs"
kind: feature
mode: brief
attempts: 3
spend:
  reported: 26.662423
  estimated: 0
  unpriced: 16
files:
  - apps/cli/assets/e2e/example.md
  - apps/cli/integration/steps-file.test.ts
  - apps/cli/src/pr-ports.ts
  - apps/cli/src/steps-file.ts
  - apps/cli/src/verify.ts
  - doc/events.json
  - e2e/example.md
  - packages/actions/src/acceptance-action.ts
  - packages/actions/src/action.ts
  - packages/actions/src/agent-action.ts
  - packages/actions/src/case-review.ts
  - packages/actions/src/index.ts
  - packages/actions/src/verify-action.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/actions/unit/verify-action-steps.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/flaky-port.ts
  - packages/conductor/src/keep-port.ts
  - packages/conductor/src/pr.ts
  - packages/conductor/src/step-outcome.ts
  - packages/conductor/unit/a-cases-file-at-build-is-a-verdict.test.ts
  - packages/conductor/unit/answer-schemas.test.ts
  - packages/conductor/unit/conduct-an-attempt-recorded-before-ticket.test.ts
  - packages/conductor/unit/conduct-the-cases-agent-runs-beside-the-implementer.test.ts
  - packages/conductor/unit/conduct-the-review-leaves-out-the-cases.test.ts
  - packages/conductor/unit/keep-port.test.ts
  - packages/conductor/unit/pr-push-open.test.ts
  - packages/conductor/unit/pr-sweep.test.ts
  - packages/conductor/unit/verify-flaky-port.test.ts
  - packages/domain/src/action.ts
  - packages/domain/src/answer-schemas.ts
  - packages/domain/src/implement-outcome.ts
  - packages/domain/src/pr-description.ts
  - packages/domain/src/prompt-ref.ts
  - packages/domain/unit/implement-outcome-cases.test.ts
  - packages/domain/unit/pr-description-acceptance.test.ts
  - packages/domain/unit/prompt-ref.test.ts
  - packages/domain/unit/recorded-cases.test.ts
  - packages/verify/src/cases.ts
  - packages/verify/src/index.ts
  - packages/verify/src/run.ts
  - packages/verify/src/translation.ts
  - packages/verify/unit/parse-cases.test.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1820/design.md
landed: 2026-12-16
domain:
  - acceptance case
  - cases.md
  - cases.steps.json
  - step translation
  - check operator
  - form check
  - verify run
  - steps file write-back
  - keep rollback
  - PR description
  - implementer guard
  - review exclusion
summary: Acceptance steps in cases.md became plain sentences. The form check
  translates each one once into cases.steps.json, keyed by sentence hash, and
  the runner executes that JSON, with `does not contain` added as an operator.
  Decided on 2026-12-16 that a person's save in the instant Lingtai writes or
  restores a file (the steps file write-back, the keep rollback, and similar)
  may be lost, with no lock or rename workaround.
---

# #1820 acceptance: every step is a sentence, translated once by the form check into cases.steps.json, which the runner runs

- [design.md](design.md)
