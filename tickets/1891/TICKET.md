---
ticket: 1891
title: "0132: a red acceptance and a seed that does not take are judged line by
  line, and the design's seeds list is built"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 0.851669
  estimated: 0
  unpriced: 1
files:
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/recipe/src/recipe.ts
  - tickets/1891/design.md
landed: 2026-12-20
domain:
  - ADR 0132
  - ADR 0108 §25
  - acceptance-red
  - verifyPlugin
  - seed
  - design note seeds list
  - tooling filing
summary: ADR 0132 now says a red `verify:` line is `acceptance-red`, judged line
  by line under ADR 0108 §25 where a judge is declared and answered as `red`
  where none is. A seed that does not take may be ruled `tooling` and filed as a
  held project bug, and the design note's `seeds:` list is recorded as built
  (#1828). The `verifyPlugin` doc comment in packages/recipe/src/recipe.ts is
  corrected to match.
---

# #1891 0132: a red acceptance and a seed that does not take are judged line by line, and the design's seeds list is built

- [design.md](design.md)
