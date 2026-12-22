---
ticket: 1872
title: "queue: a ticket closed outside Lingtai while it waits on a person is
  closed on the log too, and leaves Waiting on you"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 3.072216
  estimated: 0
  unpriced: 2
files:
  - packages/conductor/src/closed-outside.ts
  - packages/conductor/src/discover.ts
  - packages/conductor/src/queue.ts
  - packages/conductor/src/schedule.ts
  - packages/conductor/unit/closed-outside.test.ts
  - packages/conductor/unit/discover.test.ts
  - packages/conductor/unit/schedule-forwards.test.ts
  - packages/conductor/unit/schedule-locked.test.ts
  - packages/conductor/unit/schedule-pause.test.ts
  - packages/conductor/unit/schedule-slots.test.ts
  - packages/conductor/unit/three-attempts-at-once.test.ts
  - tickets/1872/design.md
landed: 2026-12-21
domain:
  - ticket
  - TicketClosed event
  - ticket lifecycle (blocked / waiting on a person)
  - task view
  - close
  - Offered.listed
  - TicketSource
  - lingtai:waiting label
summary: A waiting ticket whose GitHub or ticket-table issue is closed outside
  Lingtai is now closed on the log by the daemon's pass, with the reason "closed
  on GitHub" or "closed in the ticket table", so it leaves Waiting on you. The
  sweep runs each round in a new module, confirms each candidate with one
  getIssue call, and closes through closeEffect as the conductor only if a fresh
  read still shows the ticket blocked, so a running attempt is never touched and
  a repeat pass appends nothing.
---

# #1872 queue: a ticket closed outside Lingtai while it waits on a person is closed on the log too, and leaves Waiting on you

- [design.md](design.md)
