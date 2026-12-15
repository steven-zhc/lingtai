---
ticket: 1799
title: "fix(cli): upgrade's drain and notices keep held and fail for their
  meanings, with ✗ and a closing next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.443688
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/install.ts
  - apps/cli/src/upgrade-drain.ts
  - apps/cli/unit/layout-625.test.ts
  - apps/cli/unit/upgrade-drain.test.ts
  - tickets/1799/design.md
landed: 2026-12-15
domain:
  - lingtai upgrade
  - upgrade drain (drainScoped)
  - Drained result
  - renderNextColon (output.ts)
  - paint
  - symbol
  - install.ts upgrade path
summary: "Ticket #1799 changed only `lingtai upgrade`'s output layout, not its
  behaviour. Its drain lines now use `paint.muted` instead of `paint.held`,
  since 0121 §2 reserves `held` for something held by a person. Its refusals
  (\"not upgrading: …\") are prefixed with the `✗` fail symbol followed by plain
  text, matching `refuse`. The shim-still-runs line is plain with no `next:`,
  because the right next command depends on why the drain stopped. The success
  close ends with `next: lingtai start` via `renderNextColon`. The `uninstall`
  event-log warning at `install.ts:676-683` was left alone because it belongs to
  uninstall's own ticket."
---

# #1799 fix(cli): upgrade's drain and notices keep held and fail for their meanings, with ✗ and a closing next:

- [design.md](design.md)
