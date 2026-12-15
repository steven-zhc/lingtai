---
ticket: 1806
title: "fix(cli): run closes on next: and draws its runtime line with keyValues"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 3.482809
  estimated: 0
  unpriced: 4
files:
  - apps/cli/src/run.ts
  - apps/cli/unit/run-before-dispatch.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/unit/conduct-asks-for-approval.test.ts
  - tickets/1806/design.md
landed: 2026-12-15
domain:
  - run
  - held run
  - wait
  - ticket
  - approval
  - output renderer (keyValues)
  - runtime line
  - conductor
summary: The `lingtai run` held branch now closes on a `next:` line naming
  `lingtai approve <project> --issue <n>` (or `lingtai answer`/`lingtai status`
  when that is what the wait offers) instead of re-run prose, and the `runtime:`
  line in `statedBeforeDispatch` is drawn through `keyValues` so it uses the
  shared layout. Only printed strings change; no events, writes, or exit codes
  move, and the affected unit tests are updated to pin the new layout with
  colour off.
---

# #1806 fix(cli): run closes on next: and draws its runtime line with keyValues

- [design.md](design.md)
