---
ticket: 1926
title: "cli: seed run and verify run say each install and setup command as it
  starts, and how long it took"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.072717
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/seed-branch-live.ts
  - apps/cli/src/seed-branch.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/seed-run.test.ts
  - packages/verify/src/environment.ts
  - packages/verify/unit/announced.test.ts
  - tickets/1926/design.md
landed: 2026-12-20
domain:
  - seed run
  - verify run
  - startEnvironment
  - announced
  - prepare
  - environment setup
  - environment.log
  - SeedParts
  - seed write
summary: "`seed run` and `verify run` now print a one-line notice before each
  install step and the environment's `setup` (`$ <command>` or `setup:
  <command>`), and a `done in <t>` line after a successful one. The timing is a
  shared `announced` Effect combinator in `packages/verify`; `seed run` sends
  command output only to `environment.log`, while `verify run` keeps its
  existing install output, and failed or interrupted steps print no done line."
---

# #1926 cli: seed run and verify run say each install and setup command as it starts, and how long it took

- [design.md](design.md)
