---
ticket: 1764
title: "docs: a book chapter on acceptance — what a case is, turning it on,
  running one, reading a red"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 3.161831
  estimated: 0
  unpriced: 2
files:
  - apps/site/src/lib/docs.ts
  - apps/site/unit/docs.test.ts
  - apps/site/unit/page.test.tsx
  - doc/acceptance.md
  - doc/checks-and-spend.md
  - doc/install.md
  - doc/zh/acceptance.md
  - doc/zh/checks-and-spend.md
  - doc/zh/install.md
  - tickets/1764/design.md
landed: 2026-12-14
domain:
  - Acceptance chapter (book chapter 9, English and Chinese)
  - BOOK chapter list
  - PUBLIC_SLUGS
  - Docs index note
  - Checks and spend chapter (Next link)
  - Install chapter (chapter number references)
  - Safety and Agents chapters (renumbered to 10 and 11)
  - Docs menu (page test exclusion)
  - Docs and page unit tests
summary: Added a new book chapter, *Acceptance* (chapter 9), in English and
  Chinese, covering what a case is, how to turn acceptance on, running a case by
  hand, reading a red, and its cost. It sits after *Checks and spend* in `BOOK`
  and `PUBLIC_SLUGS`, and later chapters are renumbered, with the unit tests and
  links updated to match. ADR 0112 §13 is left stale on purpose, and the `seeds`
  link is dead until the seeds chapter lands.
---

# #1764 docs: a book chapter on acceptance — what a case is, turning it on, running one, reading a red

- [design.md](design.md)
