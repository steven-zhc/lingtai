---
ticket: 1798
title: "fix(cli): init draws its Board block in a section and its failures with ✗"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.274272
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/credentials-step.ts
  - apps/cli/src/init.ts
  - apps/cli/unit/credentials-step.test.ts
  - apps/cli/unit/init.test.ts
  - tickets/1798/design.md
landed: 2026-12-15
domain:
  - init
  - Board block
  - credentials step
  - section
  - symbol.fail
  - paint.muted
  - init tests
  - credentials-step tests
summary: "The `lingtai init` Board block now prints through `section()` as one
  indented block, or as top-level lines when the setup card is drawn, and its
  two failure lines start with the `symbol.fail()` ✗ glyph. Decision:
  `paint.muted` is removed from the Board prose because ADR 0121 §2 reserves
  muted for ids, clocks and hashes, and failure text stays plain with only the
  glyph coloured."
---

# #1798 fix(cli): init draws its Board block in a section and its failures with ✗

- [design.md](design.md)
