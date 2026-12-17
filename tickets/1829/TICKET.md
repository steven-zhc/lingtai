---
ticket: 1829
title: verify run --env runs in a worktree of its own, as seed run does; --here
  keeps the checkout
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.778977
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/cli.ts
  - apps/cli/src/commands.ts
  - apps/cli/src/seed-branch.ts
  - apps/cli/src/verify-run.ts
  - apps/cli/src/verify.ts
  - apps/cli/unit/verify-run-cli.test.ts
  - apps/cli/unit/verify-run.test.ts
  - doc/cli.json
  - doc/cli.md
  - tickets/1829/design.md
landed: 2026-12-17
domain:
  - verify run
  - --env environment
  - --here flag
  - --base flag
  - --keep flag
  - worktree
  - cases file
  - cases.steps.json
  - steps.prepared
  - seed run
  - environment port
  - verifyRun
  - environmentFromRecipe
  - cutWorktree
  - removeWorktree
  - prepare
  - SWEPT namespace
summary: "`lingtai verify run --env` now cuts a worktree of its own from the
  project's base, makes it ready with the recipe's `steps.prepared`, starts the
  environment there, and removes the worktree when the command ends; `--here`
  keeps the old behaviour in the current checkout. The translation write-back
  goes to the checkout's `cases.steps.json` rather than the worktree, so it
  survives the worktree's removal, and `prepare` runs once per command, not once
  per restart."
---

# #1829 verify run --env runs in a worktree of its own, as seed run does; --here keeps the checkout

- [design.md](design.md)
