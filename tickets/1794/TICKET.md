---
ticket: 1794
title: "fix(cli): restart draws refusals and doctor failures as ✗ things, and
  keeps amber and held for their meanings"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.210267
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/restart.ts
  - apps/cli/unit/open-daemon.test.ts
  - apps/cli/unit/restart-order.test.ts
  - apps/cli/unit/restart-render.test.ts
  - tickets/1794/design.md
landed: 2026-12-15
domain:
  - Refusal
  - RESTART_GUARDS
  - refusalLines
  - sayRefusal
  - formatFailures
  - Thing
  - DoctorResult
  - RestartPlan
  - openDaemon
  - lingtai restart
  - lingtai upgrade
summary: "`lingtai restart` now draws its refusals, doctor failures and
  override/lock lines as list-of-things blocks from the shared `output.ts`
  renderer, with `✗` on failed items and colour only where ADR 0121 gives it
  meaning. The decision was to add a `name` to `Refusal` and keep each refusal's
  existing `line` verbatim as its reason fact, so the refusal order, exit codes
  and safety guards are unchanged."
---

# #1794 fix(cli): restart draws refusals and doctor failures as ✗ things, and keeps amber and held for their meanings

- [design.md](design.md)
