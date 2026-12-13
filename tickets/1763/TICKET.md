---
ticket: 1763
title: "bug(wait): a person siding with a disputing fixer voids its findings and
  the attempt goes on, instead of re-running implement"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 9.262096
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/app/decide.tsx
  - apps/board/src/app/standing.tsx
  - apps/board/src/lib/handled.ts
  - apps/board/src/lib/history.ts
  - apps/board/src/lib/resolution-copy.ts
  - apps/board/unit/history.test.ts
  - apps/board/unit/resolution-copy-void.test.ts
  - apps/cli/unit/doctor.test.ts
  - doc/events.json
  - doc/reference.md
  - packages/conductor/src/approve.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/resolve-wait.ts
  - packages/conductor/src/ticket/commands.ts
  - packages/conductor/unit/resolve-wait-voids.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - packages/conductor/unit/what-an-attempt-writes-today.test.ts
  - packages/domain/scripts/events.ts
  - packages/domain/src/attempt-next.ts
  - packages/domain/src/control.ts
  - packages/domain/src/events.ts
  - packages/domain/src/implement-outcome.ts
  - packages/domain/src/proposal.ts
  - packages/domain/src/run-codec.ts
  - packages/domain/src/ticket-codec.ts
  - packages/domain/src/ticket.ts
  - packages/domain/src/wait.ts
  - packages/domain/test/histories.ts
  - packages/domain/unit/fixer-dispute.test.ts
  - packages/domain/unit/histories.hashes.json
  - packages/domain/unit/one-reducer.allowlist.json
  - packages/domain/unit/reducer-versions.json
  - packages/domain/unit/ticket-release-cause.test.ts
  - packages/projector/src/backlog.ts
  - packages/projector/unit/__snapshots__/ticket-report-rebuild.test.ts.snap
  - packages/projector/unit/backlog-voided.test.ts
  - tickets/1763/design.md
landed: 2026-12-13
domain:
  - Wait
  - FixerDisagrees wait reason
  - Proposal (FixerDisagrees)
  - ImplementOutcome (Disputed)
  - FindingsVoided event
  - WaitResolved event
  - Resolution (Approve, FixRefusal)
  - Finding
  - Attempt
  - Ticket
  - Ticket reducer
  - finding_backlog projection
summary: "Triage's UndecidedQuestion no longer replaces a fixer's FixerDisagrees
  row, so Approve and FixRefusal stay on it. Approve on a dispute now appends a
  FindingsVoided event beside WaitResolved, files the disputed findings to the
  backlog once, and continues at proposed on the same head when every
  blocker/major was voided, or writes FixRefusal on the undisputed rest. The
  #1714 cases row is unchanged."
---

# #1763 bug(wait): a person siding with a disputing fixer voids its findings and the attempt goes on, instead of re-running implement

- [design.md](design.md)
