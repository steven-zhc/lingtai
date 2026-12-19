---
ticket: 1874
title: "verify init: the example seed is tried where seeds run, not from a
  directory outside the repository"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.629203
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/verify-init.ts
  - apps/cli/unit/verify-init.test.ts
  - tickets/1874/design.md
landed: 2026-12-19
domain:
  - verify init
  - example seed
  - init worktree
  - seeds directory
  - trySeed
  - verifySeed
  - readSeeds
  - seed prompt
  - SEED.md note
  - seed run
summary: "`verify init` now tries its example seed where seeds run: it stages
  the seed at `<seeds>/<name>/` inside the init worktree and runs it there with
  the same cwd `seed run` uses, then removes the staged directory so the write
  phase writes the version that lands (with its note if the try failed). If a
  seed of that name already exists on the branch, the try is not run and reports
  code 2, and the seed prompt now describes the seed's directory instead of
  forbidding repository-relative paths."
---

# #1874 verify init: the example seed is tried where seeds run, not from a directory outside the repository

- [design.md](design.md)
