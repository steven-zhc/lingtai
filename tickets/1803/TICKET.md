---
ticket: 1803
title: "fix(cli): projection lag indents its table in a section"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 0.858752
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/projection.ts
  - apps/cli/unit/layout-625.test.ts
  - tickets/1803/design.md
landed: 2026-12-15
domain:
  - projection lag
  - renderProjectionLag
  - projection.ts
  - output.ts section
  - output.ts table
  - output.ts heading
  - lingtai projection lag command
  - layout-625 unit test
  - ADR 0121 output contract
summary: "`lingtai projection lag` now draws its table inside
  `section('projections', ...)` instead of flush under the heading, so every
  indent comes from `output.ts`. The table's width budget is the terminal width
  minus two columns, so a table that would overflow once indented becomes
  key/value blocks, and the function still returns `string[]` and `--json` is
  unchanged."
---

# #1803 fix(cli): projection lag indents its table in a section

- [design.md](design.md)
