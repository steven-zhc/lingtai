---
ticket: 1765
title: "docs: a book chapter on seeds — writing a SEED.md, params, needs,
  taken-if, seed run"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 2.219888
  estimated: 0
  unpriced: 2
files:
  - apps/site/src/lib/docs.ts
  - apps/site/unit/docs.test.ts
  - apps/site/unit/page.test.tsx
  - doc/acceptance.md
  - doc/install.md
  - doc/seeds.md
  - doc/zh/acceptance.md
  - doc/zh/install.md
  - doc/zh/seeds.md
  - tickets/1765/design.md
landed: 2026-12-14
domain:
  - Seed
  - SEED.md
  - Seed params
  - taken-if
  - taken-when
  - needs
  - Seed chain
  - Seed run
  - Seed write
  - Book chapter
  - BOOK
  - PUBLIC_SLUGS
  - write-seed skill
  - ADR 0132
summary: Added a new book chapter, "Seeds" (chapter 10), in English
  (doc/seeds.md) and Chinese (doc/zh/seeds.md), covering what a SEED.md holds,
  params versus new seeds, taken-if and why it names its params, needs and the
  chain, writing seeds, seed run, and failed takes. The chapter is registered in
  BOOK and PUBLIC_SLUGS, the later chapters are renumbered, and the examples are
  copied from the shipped e2e/seeds files on main, with the design note's
  decision to pin the project SEED.md verbatim in a test.
---

# #1765 docs: a book chapter on seeds — writing a SEED.md, params, needs, taken-if, seed run

- [design.md](design.md)
