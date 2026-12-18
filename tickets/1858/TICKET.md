---
ticket: 1858
title: "build: a change to the verification path skips acceptance and is checked
  by its unit tests, and status names the restart it needs"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.403021
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/doctor.ts
  - apps/cli/src/status.ts
  - apps/cli/src/verification-path-hint.ts
  - apps/cli/unit/verification-path-hint.test.ts
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/actions/src/index.ts
  - packages/actions/src/verification-path.ts
  - packages/actions/src/verify-action.ts
  - packages/actions/unit/verification-path.test.ts
  - packages/conductor/src/conduct.ts
  - packages/domain/src/action.ts
  - packages/domain/src/pr-description.ts
  - packages/domain/unit/pr-description-acceptance.test.ts
  - tickets/1858/design.md
landed: 2026-12-18
domain:
  - VerificationPath
  - verify action
  - changedFiles dependency
  - acceptance record (AcceptanceNotPassed)
  - PR description
  - restart hint
  - status
  - doctor
  - ADR 0132
summary: A change touching the verification path now skips `build`'s acceptance
  run and passes with "acceptance skipped", because the daemon's loaded runner
  would judge the new code. The unit tests are the check, the PR body names the
  skipped files and use cases, and `status` and `doctor` name the daemon restart
  owed until the daemon runs a commit containing the change.
---

# #1858 build: a change to the verification path skips acceptance and is checked by its unit tests, and status names the restart it needs

- [design.md](design.md)
