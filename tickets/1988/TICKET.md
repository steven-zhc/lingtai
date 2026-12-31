---
ticket: 1988
title: A case can check that two elements line up, or that something has the
  same space on both sides
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.360566
  estimated: 0
  unpriced: 4
files:
  - apps/cli/unit/verify-machine.test.ts
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/verify/integration/align.test.ts
  - packages/verify/src/align.ts
  - packages/verify/src/cases.ts
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/src/translation.ts
  - packages/verify/unit/align.test.ts
  - packages/verify/unit/parse-cases.test.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1988/design.md
landed: 2026-12-29
domain:
  - "check: align form"
  - "check: same space form"
  - STEP_TABLE
  - RULES (translation)
  - Page port (seen, window)
  - PLACE_SYSTEM model call
  - align comparison module
  - ADR 0132 §2 step-forms table
summary: "Two new `check:` forms, `align <edge> of <A> and <B>` and `same space
  left/right/above/below of <A> in <B>`, let an acceptance case check that
  elements line up or have equal space on both sides. The model names the
  elements, and code compares their rendered text rectangles (or their boxes
  when they draw a border or background) within a fixed 1 CSS pixel tolerance,
  so a page with a title out of line with the logo now fails. Decision:
  positions are read through two new `Page` methods, `seen` and `window`, and
  `window` uses `clientWidth` so the scrollbar is excluded."
---

# #1988 A case can check that two elements line up, or that something has the same space on both sides

- [design.md](design.md)
