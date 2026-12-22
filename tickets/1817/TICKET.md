---
ticket: 1817
title: "add: the closing steps name lingtai verify init while the project has no
  acceptance environment"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 1.450112
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/add.ts
  - apps/cli/src/next-steps.ts
  - apps/cli/unit/add.test.ts
  - apps/cli/unit/next-steps.test.ts
  - tickets/1817/design.md
landed: 2026-12-16
domain:
  - addSteps (closing block)
  - lingtai add
  - lingtai verify init
  - recipe verify.environments
  - next-steps unit tests
summary: "`addSteps` in `apps/cli/src/next-steps.ts` now takes a required
  `verify` field. When the recipe declares no `verify.environments`, the closing
  block of `lingtai add` adds a `lingtai verify init --project <p>` step before
  the first ticket step: a `cd <checkout> &&` prefix for local projects, or
  \"run in a checkout of <owner/repo>\" for GitHub projects, with no invented
  path. When an environment is declared, the block is unchanged. The field sits
  on the addSteps parameter type rather than `TicketSource`, so `init`'s `Here`
  path is not affected, and the step is worded as interactive because `verify
  init` asks yes/no."
---

# #1817 add: the closing steps name lingtai verify init while the project has no acceptance environment

- [design.md](design.md)
