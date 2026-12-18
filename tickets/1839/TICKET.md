---
ticket: 1839
title: "verify run --env runs a cases file's given: seeds as acceptance does,
  and --base says a seed needs --env"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 3.323796
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/commands.ts
  - apps/cli/src/verify.ts
  - apps/cli/unit/verify-run-seed.test.ts
  - doc/cli.json
  - doc/cli.md
  - tickets/1839/design.md
landed: 2026-12-18
domain:
  - verify run
  - "given: line"
  - --env
  - --base
  - seed port (seedPortOver)
  - RunningEnvironment
  - StartedEnvironment
  - enterEnvironment
  - runCases
  - seed run
  - spend line
  - seeds.log
  - verify.ts
  - commands.ts help text
  - doc/cli.md
  - doc/cli.json
summary: "`verify run --env` now runs each `given:` line's seed through the same
  `seedPortOver` builder the build acceptance run and `seed run` use. The port
  is rebuilt over each new environment instance (restart), a reset keeps it and
  clears `cookies.txt`, and seed spend is counted in the printed spend line.
  Under `--base` a `given:` stays broken, with a message that names `--env` and
  `lingtai seed run` instead of \"no seed declared\", by passing a seed port
  that refuses rather than an absent one."
---

# #1839 verify run --env runs a cases file's given: seeds as acceptance does, and --base says a seed needs --env

- [design.md](design.md)
