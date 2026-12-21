---
ticket: 1906
title: "seeds chapter: the LocalLibrary seeds make author, book and copy, each
  answering for its own params"
kind: documentation
mode: brief
attempts: 2
spend:
  reported: 2.881019
  estimated: 0
  unpriced: 1
files:
  - apps/site/unit/docs.test.ts
  - doc/img/seeds-chain.svg
  - doc/seeds.md
  - tickets/1906/design.md
landed: 2026-12-21
domain:
  - seed
  - SEED.md
  - LocalLibrary chain (author, book, bookinstance)
  - taken-if
  - repeats
  - seed run
  - held bug (tooling filing)
  - seeds chapter (doc/seeds.md)
  - seeds-chain diagram
  - docs test
summary: Rewrote the English seeds chapter (doc/seeds.md) around the
  LocalLibrary chain author → book → bookinstance, redrew
  doc/img/seeds-chain.svg to match, and split the docs test so the English page
  checks the new example while the Chinese page keeps the bookstore until its
  twin ticket. Decided to quote the Express bookinstance SEED.md verbatim from
  fork commit 7f822dc, with no NODE_USE_ENV_PROXY prefix since the seed shell
  sets it, and to describe a failing seed as a red line a judge may rule tooling
  and file as a held bug.
---

# #1906 seeds chapter: the LocalLibrary seeds make author, book and copy, each answering for its own params

- [design.md](design.md)
