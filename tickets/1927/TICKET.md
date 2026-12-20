---
ticket: 1927
title: "domain: a ticket snapshot whose triage answers predate `target` decodes,
  so no read reduces from version 1 for it"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.463054
  estimated: 0
  unpriced: 1
files:
  - packages/domain/src/ticket-codec.ts
  - packages/domain/src/ticket.ts
  - packages/domain/unit/reducer-versions.json
  - packages/domain/unit/ticket-release-cause.test.ts
  - packages/domain/unit/ticket-triage-target-roundtrip.test.ts
  - packages/event-store/unit/snapshot-read-triage-target.test.ts
  - tickets/1927/design.md
landed: 2026-12-20
domain:
  - TicketState
  - ticketReducer
  - WaitTriaged
  - TriageResult
  - UndecidedQuestion
  - AnswerTarget
  - TicketCodec
  - ticket snapshot (stream_snapshots)
summary: "A triage answer logged before #1812 has no `target` key, so its
  snapshot failed decode and every ticket read reduced from version 1. The
  reducer now normalises the triage result through `TriageResult` where
  `WaitTriaged` stores it, so reduced state holds `target: null`, and
  `ticketReducer.version` is bumped to 18 to void the stale version-17
  snapshots. `firstDifference` and the event schemas are unchanged."
---

# #1927 domain: a ticket snapshot whose triage answers predate `target` decodes, so no read reduces from version 1 for it

- [design.md](design.md)
