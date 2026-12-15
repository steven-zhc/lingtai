---
ticket: 1800
title: "fix(cli): rollback closes on next: instead of prose"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.329705
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/install.ts
  - apps/cli/unit/layout-625.test.ts
  - tickets/1800/design.md
landed: 2026-12-15
domain:
  - rollback
  - install.ts (CLI install/rollback/upgrade/uninstall)
  - "output.ts (CLI output renderer: renderNextColon, paint, symbol)"
  - ADR 0121 (CLI output layout rules)
  - shim / ~/.lingtai/versions install layout
  - lingtai shutdown / start (conductor lifecycle)
summary: "Rollback's success output now closes on a single `next: lingtai
  shutdown, then lingtai start` line via the shared renderer, instead of putting
  that command inside muted prose, so the command is the closing line and
  failures keep their `✗`. Chose the shutdown-then-start sequence over `&&`
  (which would race the lock) and over `lingtai restart` (unverified and outside
  a layout-only ticket); only the rollback success branch changed, and `refuse`,
  `upgrade` and `uninstall` are untouched."
---

# #1800 fix(cli): rollback closes on next: instead of prose

- [design.md](design.md)
