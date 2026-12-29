---
ticket: 1984
title: A check that something is selected, pressed or expanded reads the page's
  own state
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.679477
  estimated: 0
  unpriced: 3
files:
  - apps/cli/unit/verify-machine.test.ts
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/verify/src/cases.ts
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/src/translation.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/shown.test.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1984/design.md
landed: 2026-12-29
domain:
  - ElementFacts
  - shownOf
  - Page.shown
  - state check
  - check step
  - translation RULES
  - ADR 0132 §2 check row
summary: "A `check:` that an element is selected, pressed or expanded is now
  answered from the element's ARIA state (aria-current or aria-selected,
  aria-pressed, aria-expanded) rather than from the label the model returned, so
  a correct page no longer fails on `= selected`. The decision: for an unquoted
  state word on a non-checkbox, radio or select, code reads the state and the
  model only names the element; an element with no such attribute fails as
  \"declares no state\" and is never read as the negative, and a quoted value
  such as `= \"Selected\"` stays a text check."
---

# #1984 A check that something is selected, pressed or expanded reads the page's own state

- [design.md](design.md)
