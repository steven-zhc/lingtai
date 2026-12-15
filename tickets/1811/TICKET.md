---
ticket: 1811
title: "bug(acceptance): whoWrote reads an implementer's restore of the cases as
  a person's, so no cases agent writes them again"
kind: bug
mode: brief
attempts: 2
spend:
  reported: 3.456537
  estimated: 0
  unpriced: 4
files:
  - packages/conductor/src/keep-port.ts
  - packages/conductor/unit/keep-port.test.ts
  - tickets/1811/design.md
landed: 2026-12-15
domain:
  - makeWhoWrote
  - whoWrote
  - isAcceptanceSubject
  - acceptance cases file (tickets/<issue>/cases.md)
  - cases agent
  - implementer commit
  - keep-port.test.ts
  - WhoWrote result tags (nobody, ours, a-person, unreadable)
summary: makeWhoWrote in keep-port.ts now treats cases as Lingtai's when the
  blob at HEAD matches the blob at the last commit whose subject passes
  isAcceptanceSubject, whatever commit touched the path last, so an
  implementer's drop-and-restore no longer reads as a person's. It walks the log
  with %H%x00%s and applies isAcceptanceSubject exactly (no prefix or grep
  match), keeps the existing four return tags and callers, and rewrites the
  keep-port tests around a fake keyed on the tree-ish.
---

# #1811 bug(acceptance): whoWrote reads an implementer's restore of the cases as a person's, so no cases agent writes them again

- [design.md](design.md)
