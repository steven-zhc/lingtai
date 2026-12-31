---
ticket: 1980
title: The Use cases chip is as wide as its label, and its text is readable when
  it is chosen
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.698419
  estimated: 0
  unpriced: 1
files:
  - apps/board/src/app/globals.css
  - apps/board/unit/chip-css.test.ts
  - doc/design/the-board-style.md
  - tickets/1980/cases.md
  - tickets/1980/cases.steps.json
  - tickets/1980/design.md
landed: 2026-12-29
domain:
  - Use cases chip
  - attempt chip
  - stepper
  - ticket page
  - board stylesheet (globals.css)
  - chip CSS test
  - board style doc
summary: The Use cases chip on the ticket page now takes its width from its
  label, so the label sits on one line, and its text is `--surface` when chosen,
  matching the other chosen chips. The attempt chips stay 26×22px, and the fix
  is pinned by a CSS-text unit test plus a sentence in the stepper section of
  the board style doc.
---

# #1980 The Use cases chip is as wide as its label, and its text is readable when it is chosen

- [design.md](design.md)
- [cases.md](cases.md)
