---
ticket: 1850
title: seed, verify and pr take the project from the checkout they are run in,
  so --project is needed only outside one
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.907806
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/cli.ts
  - apps/cli/src/pr.ts
  - apps/cli/src/seed-branch-live.ts
  - apps/cli/src/verify-init.ts
  - apps/cli/src/verify-run.ts
  - apps/cli/src/verify.ts
  - apps/cli/unit/answer-cli.test.ts
  - apps/cli/unit/choose-project.test.ts
  - tickets/1850/design.md
landed: 2026-12-18
domain:
  - chooseProject
  - projectPorts
  - callerDirectory
  - matchCheckout
  - checkout git port
  - ProjectState.owner
  - recipe repo.remote
  - verify run checkoutRoot
summary: "seed, verify and pr now pick the project from the caller's checkout
  when --project is omitted: chooseProject gains a step between \"named\" and
  \"only one registered\" that matches the git root (or its origin URL for
  GitHub projects) against registered projects, reading INIT_CWD first so pnpm
  lingtai uses the caller's directory. Decision: a single match wins, two
  matches are refused by name, no match or no git falls through to the existing
  rule, and the git lookup sits behind a port so unit tests never spawn git."
---

# #1850 seed, verify and pr take the project from the checkout they are run in, so --project is needed only outside one

- [design.md](design.md)
