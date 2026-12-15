---
ticket: 1802
title: "fix(cli): clean draws a heading, a table of what it found, ✗ on
  failures, and next: lingtai clean --yes"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.872845
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/clean.ts
  - apps/cli/src/cli.ts
  - apps/cli/src/output.ts
  - apps/cli/unit/clean.test.ts
  - tickets/1802/design.md
landed: 2026-12-15
domain:
  - clean command
  - cleanEffect
  - renderClean
  - CleanOptions
  - clean table (STATE, PATH, SIZE, WHY)
  - output.ts layout helpers (heading, table, keyValues, renderNextColon)
  - cleanListingEffect
  - doctor check
summary: "`lingtai clean` now draws a heading, a STATE/PATH/SIZE/WHY table with
  `✗` on unchecked and failed rows, a key/value total, and a flush-left `next:
  lingtai clean --yes` hint. The layout lives in a pure `renderClean` function
  that `cleanEffect` calls, and the table is printed after the removals rather
  than row by row, because `table()` must measure all rows first. What gets
  removed is unchanged."
---

# #1802 fix(cli): clean draws a heading, a table of what it found, ✗ on failures, and next: lingtai clean --yes

- [design.md](design.md)
