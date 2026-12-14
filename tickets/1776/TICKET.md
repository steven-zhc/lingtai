---
ticket: 1776
title: "fix(cli): attach lists the logs that are here as a table in a section"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.182133
  estimated: 0
  unpriced: 2
files:
  - apps/cli/integration/attach.test.ts
  - apps/cli/src/attach.ts
  - apps/cli/src/output.ts
  - apps/cli/unit/attach-not-found.test.ts
  - apps/cli/unit/layout-624.test.ts
  - tickets/1776/design.md
landed: 2026-12-14
domain:
  - attach
  - attachHeader
  - noRunLog
  - table
  - section
  - keyValues
  - paintOn
summary: The no-run listing and the header of `lingtai attach` now use the
  shared `section`/`table`/`keyValues` renderers instead of hand-written spaces
  and a TAB. The not-found block is built by a pure `noRunLog` function and
  written to stderr with a stderr-aware ink, and `table` gains an optional `ink`
  parameter so stderr output does not carry stdout's colour decision. The
  command's behaviour, exit codes and the run's own lines are unchanged.
---

# #1776 fix(cli): attach lists the logs that are here as a table in a section

- [design.md](design.md)
