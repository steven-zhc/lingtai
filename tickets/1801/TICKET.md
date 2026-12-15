---
ticket: 1801
title: "fix(cli): uninstall reports what is left as key/value, without amber or
  bold, and closes on next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.015057
  estimated: 0
  unpriced: 2
files:
  - apps/cli/integration/install.test.ts
  - apps/cli/src/cli.ts
  - apps/cli/src/install.ts
  - apps/cli/unit/layout-625.test.ts
  - tickets/1801/design.md
landed: 2026-12-15
domain:
  - uninstall
  - install.ts
  - GitHub App leftover
  - conductor lock
  - running-process refusal
  - pid table
  - key/value block
  - "next: line"
  - output.ts renderer
  - cli.ts UninstallRequest
  - ADR 0121 layout rules
  - SQLite log
summary: "Reworked the output of `lingtai uninstall` so the leftovers (GitHub
  App, key, log) render as a muted/plain key/value block instead of amber and
  bold lines, the running-process and lock-holder refusals show their pid list
  as a table, and the command closes with a `next:` line naming `lingtai
  shutdown`. Decision: layout only, with the three renderers extracted as pure
  `string[]` functions in `install.ts` (columns passed via options from
  `cli.ts`), and the removal logic, `keyKept` computation, and the pre-question
  warning's position left unchanged, the warning merely losing its red."
---

# #1801 fix(cli): uninstall reports what is left as key/value, without amber or bold, and closes on next:

- [design.md](design.md)
