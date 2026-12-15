---
ticket: 1814
title: "pr-fix for PR #1813: CI red in integration (postgres), integration (sqlite)"
kind: lingtai:pr-fix
mode: brief
attempts: 1
spend:
  reported: 1.018433
  estimated: 0
  unpriced: 1
files:
  - apps/cli/integration/service.test.ts
  - tickets/1814/design.md
landed: 2026-12-15
domain:
  - service status
  - service install
  - launchd job block
summary: The launchd integration assertions in
  apps/cli/integration/service.test.ts were updated to the one-block-per-job
  layout (supervisor, via, and daemon facts) that service status and install now
  print, after CI showed the tests still pinned the old layout. The decision was
  to leave apps/cli/src unchanged because the output change was intended, and
  the fix was verified only by unit tests and the PR's CI rerun.
---

# #1814 pr-fix for PR #1813: CI red in integration (postgres), integration (sqlite)

- [design.md](design.md)
