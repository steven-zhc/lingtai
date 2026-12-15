---
ticket: 1774
title: "fix(cli): status draws its waits and decisions as a list of things, ids
  muted, every line in a section"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.707808
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/output.ts
  - apps/cli/src/status.ts
  - apps/cli/src/wait-command.ts
  - apps/cli/unit/status.test.ts
  - apps/cli/unit/wait-command.test.ts
  - tickets/1774/design.md
landed: 2026-12-14
domain:
  - lingtai status
  - renderStatus
  - Thing (output.ts list-of-things renderer)
  - StatusWait
  - wait-command waitEntries / waitCommand
  - Spend section
  - Locks section
  - Project / Queue / Waiting on you / Decided for you sections
  - "next: closing line"
  - statusJson (unchanged)
summary: "`lingtai status` now draws its waits and decisions as 0121's list of
  things inside sections under each project heading, with `#n` muted, no
  hand-written indentation, and reached day ceilings shown plain rather than as
  a failure. The closing `next:` names only the first ranked wait's command, via
  `renderNextColon`, and is omitted when no wait is ranked. `--json` is
  unchanged; the only shared-API change is that `Thing` gained `waiting` and
  `id` options."
---

# #1774 fix(cli): status draws its waits and decisions as a list of things, ids muted, every line in a section

- [design.md](design.md)
