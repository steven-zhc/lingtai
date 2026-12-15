---
ticket: 1805
title: "fix(cli): verify is marked changes, decides colour only in coloured(),
  and draws results as a table closing on next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.828913
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/commands.ts
  - apps/cli/src/verify-init.ts
  - apps/cli/src/verify-install.ts
  - apps/cli/src/verify-print.ts
  - apps/cli/src/verify.ts
  - apps/cli/unit/verify-init.test.ts
  - apps/cli/unit/verify-install.test.ts
  - apps/cli/unit/verify-print.test.ts
  - doc/cli.json
  - doc/cli.md
  - tickets/1805/design.md
landed: 2026-12-15
domain:
  - verify command
  - verify run results table
  - verify init
  - verify install
  - verify print renderer (linesFor / plainPrint)
  - command effect metadata (commands.ts)
  - doc/cli.md
  - seed run / seed write output (shared livePrint)
summary: "The `verify` command is now marked `effect: 'changes'`, and colour is
  decided only by `coloured()`, so plain and coloured output share one layout.
  Results render as a table with ✓/✗ and a `next: npx allure serve <path>` line,
  and `verify install` prints a heading with a ✓/✗ verdict on stdout. The shared
  renderer also changes `seed run`, `seed write`, `merge` and `drop` to draw the
  same layout on pipes, which the design accepts as the 0121 §3 rule applied to
  the shared helper."
---

# #1805 fix(cli): verify is marked changes, decides colour only in coloured(), and draws results as a table closing on next:

- [design.md](design.md)
