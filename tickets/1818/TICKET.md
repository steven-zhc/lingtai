---
ticket: 1818
title: "verify init: the environment's files are written in a worktree cut from
  the landing branch and land there on yes, never in the checkout"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 4.56074
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/cli.ts
  - apps/cli/src/commands.ts
  - apps/cli/src/seed-branch.ts
  - apps/cli/src/seed-run.ts
  - apps/cli/src/verify-init.ts
  - apps/cli/unit/seed-branch-cli.test.ts
  - apps/cli/unit/seed-run.test.ts
  - apps/cli/unit/verify-init.test.ts
  - doc/cli.json
  - doc/cli.md
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - tickets/1818/design.md
landed: 2026-12-16
domain:
  - verify init
  - landing branch
  - SeedFacts.target
  - worktree
  - example seed
  - write-seed skill
  - cases example
  - environment recipe (verify.environments)
  - seed list
  - seed show
  - seed write
  - seed merge
  - seed run
  - SeedBranchParts
  - ADR 0132 §13
summary: "`lingtai verify init` now writes its example seed, the write-seed
  skill and the cases example into a worktree cut from the landing branch
  (`SeedFacts.target`), commits them, and lands them with the same push `seed
  merge` makes when the person answers yes, so the checkout is never touched and
  no `verify/<name>` branch is created. The files are force-added by explicit
  path because `.claude/` is globally ignored, `seed list` and `seed show` read
  the landing branch (with `--here` for the checkout), and ADR 0132 §13 is
  edited in place."
---

# #1818 verify init: the environment's files are written in a worktree cut from the landing branch and land there on yes, never in the checkout

- [design.md](design.md)
