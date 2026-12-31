---
ticket: 1983
title: A count check counts the elements on the page, not the words in one
  element's text
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.893455
  estimated: 0
  unpriced: 2
files:
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/verify/src/run.ts
  - packages/verify/unit/run.test.ts
  - tickets/1983/design.md
landed: 2026-12-29
domain:
  - count = operator
  - checkValue (verify runner)
  - COUNT_SYSTEM / COUNT_SCHEMA prompt
  - snapshot ref
  - compare
  - ADR 0132 §2 check row
summary: The `count =` check now asks the model for the refs of the matching
  elements instead of a number, and code checks each ref is in the snapshot,
  drops repeats, and counts them, so elements with no text or with non-string
  text count correctly. The model never counts, and the other operators keep the
  check that the value is in the element's text.
---

# #1983 A count check counts the elements on the page, not the words in one element's text

- [design.md](design.md)
