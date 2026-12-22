---
ticket: 1925
title: "cli: lingtai ticket takes the project from the checkout it is run in, as
  verify and seed do"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.258095
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/ticket.ts
  - apps/cli/unit/ticket.test.ts
  - tickets/1925/design.md
landed: 2026-12-20
domain:
  - findProject
  - TicketReading
  - ProjectPorts
  - chooseProject
  - pickProject
  - readTicketListing
  - ProjectState
  - TicketRefusal
  - ambiguous-project refusal code
summary: "The `lingtai ticket` verbs (list, new, close, edit) now pick their
  project as `verify` and `seed` do: the named `--project`, else the only
  registered project, else the project whose checkout the command runs in. The
  refusal stays for zero or several checkout matches, and it lists the matched
  names. The checkout lookup reuses `ProjectPorts.here` through an injected
  `here` port on `TicketReading`, so unit tests fake it."
---

# #1925 cli: lingtai ticket takes the project from the checkout it is run in, as verify and seed do

- [design.md](design.md)
