---
ticket: 1989
title: A tooling fault in acceptance is said on the ticket and the PR, and opens
  no ticket
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.977422
  estimated: 0
  unpriced: 3
files:
  - doc/decisions/0108-a-refusal-buys-a-round.md
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/actions/src/verify-action.ts
  - packages/actions/unit/verify-action-blocked.test.ts
  - packages/conductor/src/attempt-steps.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/proposed-route.ts
  - packages/conductor/src/tooling-filing.ts
  - packages/conductor/unit/a-judge-answers-acceptance-red-by-line.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - packages/conductor/unit/tooling-filing.test.ts
  - packages/conductor/unit/tooling-lines-are-blocked.test.ts
  - packages/domain/src/blocked-line.ts
  - packages/domain/src/pr-description.ts
  - packages/domain/unit/blocked-line-words.test.ts
  - packages/domain/unit/pr-description-acceptance.test.ts
  - tickets/1989/design.md
landed: 2026-12-29
domain:
  - BlockedLine
  - ToolingEvidence
  - Tooling line (judge verdict)
  - Attempt
  - Seed
  - Blocked-line words (blockedWords)
  - Route decision (linesReply)
  - PR description (acceptance)
  - Ticket page (build evidence)
  - ADR 0108 §25
  - ADR 0132 §12
summary: A tooling fault no longer opens or comments on any GitHub ticket. The
  judge's answer now yields the blocked record directly through a pure
  `blockedOf` in the domain package, `tooling-filing.ts` and its test are
  deleted, and the PR and ticket page name the fault as Lingtai's or the project
  seed's. `linesReply` no longer routes an unfiled tooling line to a person; the
  `blocked` record is guaranteed by the judge's validation.
---

# #1989 A tooling fault in acceptance is said on the ticket and the PR, and opens no ticket

- [design.md](design.md)
