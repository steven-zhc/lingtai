---
ticket: 1808
title: "bug(seed): seed run starts the environment in a worktree of its own, not
  in the checkout it is typed in"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 4.613676
  estimated: 0
  unpriced: 4
files:
  - apps/cli/src/clean.ts
  - apps/cli/src/cli.ts
  - apps/cli/src/commands.ts
  - apps/cli/src/seed-branch-live.ts
  - apps/cli/src/seed-branch.ts
  - apps/cli/src/seed-run.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/clean.test.ts
  - apps/cli/unit/seed-branch-cli.test.ts
  - apps/cli/unit/seed-run.test.ts
  - doc/cli.json
  - doc/cli.md
  - packages/actions/src/command.ts
  - tickets/1808/design.md
landed: 2026-12-14
domain:
  - seed run
  - seed write worktree session (seed-branch)
  - seed worktree
  - verifySeed
  - SeedParts
  - environment start
  - prepared steps
  - lingtai clean
  - --here flag
  - --keep flag
  - worktree sweep (reclaimPending)
summary: "`lingtai seed run` now cuts its own git worktree from the project's
  base branch, runs the recipe's `prepared:` run actions there (such as `pnpm
  install`), and starts the environment in it, so it no longer clashes with a
  board already running in the checkout. The worktree is removed after the run,
  and `--keep` keeps it and prints its path; a new `--here` flag keeps the old
  run-in-current-checkout behaviour."
---

# #1808 bug(seed): seed run starts the environment in a worktree of its own, not in the checkout it is typed in

- [design.md](design.md)
