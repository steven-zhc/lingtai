---
ticket: 1966
title: The Effect ratchet's two repository-wide tests share one walk and one
  parse, and finish well inside the 20s limit
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 6.754326
  estimated: 0
  unpriced: 5
files:
  - packages/domain/unit/effect-ratchet.test.ts
  - tickets/1966/design.md
landed: 2026-12-26
domain:
  - effect-ratchet.test.ts
  - effect-ratchet.baseline.json
  - unreferencedFaces
  - countTree
  - emptyContextExportsOf
  - walkRepository
  - sources
  - tree
  - checkFaces
  - checkExclusions
  - tickets/1966/design.md
summary: "The two repository-wide cases in effect-ratchet.test.ts now share one
  walk and one memoised read and parse of the sources, instead of each walking
  and parsing the tree on its own, so they finish well inside the 20 s unit-test
  limit under a loaded build. The decision was a speed-only change: counts,
  baseline values, timeouts and the string-based test API stay as they were, and
  a shared lazy memo replaces a beforeAll hook so a parse error still fails only
  the case that reads the broken file."
---

# #1966 The Effect ratchet's two repository-wide tests share one walk and one parse, and finish well inside the 20s limit

- [design.md](design.md)
