---
ticket: 1714
title: "feature(acceptance): a red verify runs the fixer and the cases agent
  together, and a case changes only quoting the ticket"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 10.054415
  estimated: 0
  unpriced: 5
files:
  - apps/cli/src/pr-ports.ts
  - packages/actions/src/acceptance-action.ts
  - packages/actions/src/action.ts
  - packages/actions/src/case-review.ts
  - packages/actions/src/index.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/fix.ts
  - packages/conductor/src/keep-port.ts
  - packages/conductor/src/pr.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/src/step-outcome.ts
  - packages/conductor/src/triage.ts
  - packages/conductor/unit/answer-schemas.test.ts
  - packages/conductor/unit/keep-port.test.ts
  - packages/conductor/unit/last-ended-built-by-verify.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - packages/conductor/unit/step-matrix.test.ts
  - packages/domain/src/action.ts
  - packages/domain/src/answer-schemas.ts
  - packages/domain/src/attempt-next.ts
  - packages/domain/src/events.ts
  - packages/domain/src/failure/respond.ts
  - packages/domain/src/pr-description.ts
  - packages/domain/src/proposal.ts
  - packages/domain/src/wait-words.ts
  - packages/domain/src/wait.ts
  - packages/domain/unit/attempt-next.test.ts
  - packages/domain/unit/fixer-disagrees-cases.test.ts
  - packages/domain/unit/pr-description-acceptance.test.ts
  - tickets/1714/design.md
landed: 2026-12-13
domain:
  - acceptance action
  - acceptance cases agent
  - fix round
  - fixer
  - verify step
  - verify red
  - build step
  - implement step
  - Disputed outcome
  - FixerDisagrees wait
  - attempt
  - triage
  - keep port
  - round subject
  - PR description
  - ADR 0132
summary: "On a red `verify:` at build, every fix round now runs the fixer and
  the acceptance cases agent in sequence within the same implement visit, with
  the cases agent running after the fixer so it can see the fixer's `Disputed`.
  The cases agent answers either \"stand\" or per-line edits, each quoting a
  sentence of the ticket body; any unquoted or unfound edit refuses the whole
  answer. Accepted case changes are checked and committed alone as
  `test(acceptance): the cases for #<n>, round <k>`, and a round where neither
  agent changed anything reaches a person. `FixerDisagrees` no longer goes
  straight to a person on a `verify:` red, and the PR body lists each round's
  changed lines and quotations."
---

# #1714 feature(acceptance): a red verify runs the fixer and the cases agent together, and a case changes only quoting the ticket

- [design.md](design.md)
