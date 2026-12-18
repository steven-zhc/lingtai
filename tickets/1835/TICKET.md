---
ticket: 1835
title: an environment stop offers start-new-attempt --into-body, so a person can
  write the way round it into the body
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.853282
  estimated: 0
  unpriced: 1
files:
  - apps/cli/unit/wait-command.test.ts
  - packages/conductor/unit/edit-body.test.ts
  - packages/domain/src/wait.ts
  - packages/domain/unit/wait.test.ts
  - tickets/1835/design.md
landed: 2026-12-18
domain:
  - Wait
  - EnvironmentFailed (wait reason)
  - ProposedEscalated
  - WaitResolution
  - EditBodyAndStartNewAttempt
  - StartNewAttempt
  - Close
  - WaitResolved (event)
  - Ticket
  - Ticket body
summary: An environment-stopped wait (`EnvironmentFailed`) now offers
  `EditBodyAndStartNewAttempt` beside `StartNewAttempt` and `Close`, so
  `start-new-attempt --into-body` writes the body and starts a new attempt in
  one command instead of being refused as `not-offered`. The decision is that a
  person may change the ticket's scope to get past an environment stop, but no
  round or `FixRefusal`/`RedoStep` is bought, and
  `SetupRefused`/`SandboxRefused` keep their existing row.
---

# #1835 an environment stop offers start-new-attempt --into-body, so a person can write the way round it into the body

- [design.md](design.md)
