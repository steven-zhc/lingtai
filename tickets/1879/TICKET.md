---
ticket: 1879
title: "seed: seed write and verify init prove a seed by five answers before it lands"
kind: feature
mode: brief
attempts: 2
spend:
  reported: 11.180179
  estimated: 0
  unpriced: 10
files:
  - apps/cli/assets/skills/write-seed/SKILL.md
  - apps/cli/src/commands.ts
  - apps/cli/src/seed-branch-live.ts
  - apps/cli/src/seed-branch.ts
  - apps/cli/src/seed-port.ts
  - apps/cli/src/verify-init.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/seed-branch.test.ts
  - apps/cli/unit/verify-init.test.ts
  - apps/cli/unit/verify-seed.test.ts
  - doc/cli.json
  - doc/cli.md
  - packages/verify/src/index.ts
  - packages/verify/src/seed-answer.ts
  - packages/verify/src/seed-loop.ts
  - packages/verify/src/seed-prove.ts
  - packages/verify/unit/seed-loop.test.ts
  - packages/verify/unit/seed-prove.test.ts
  - tickets/1879/design.md
landed: 2026-12-19
domain:
  - seed
  - seed proof
  - taken-if
  - run
  - params
  - repeats
  - example seed
  - wrong answer
  - environment
  - verify init
  - seed write
  - seeds.log
summary: "`seed write` and `verify init` now prove a seed by five answers in one
  environment before it lands: `taken-if:` false, `run:` made, `taken-if:` true,
  `taken-if:` with params no line has made false, and for a `repeats:` seed a
  second row that `taken-if:` then answers true for. One function in
  `packages/verify` runs these calls and returns the first wrong answer, which
  goes back to the agent verbatim; #1875's two-line repeats try is removed, and
  `verify init` writes its example seed however the proof ended, with a note
  when it is not proven."
---

# #1879 seed: seed write and verify init prove a seed by five answers before it lands

- [design.md](design.md)
