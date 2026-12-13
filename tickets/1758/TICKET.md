---
ticket: 1758
title: "feature(seed): a given: line runs its seed's needs from the top, params
  chosen once, each seed skipped when its taken-if holds"
kind: feature
mode: brief
attempts: 2
spend:
  reported: 10.216169
  estimated: 0
  unpriced: 8
files:
  - apps/cli/src/seed-port.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/verify-machine.test.ts
  - packages/verify/src/index.ts
  - packages/verify/src/placeholders.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/src/seed-loop.ts
  - packages/verify/src/seeds.ts
  - packages/verify/unit/placeholders.test.ts
  - packages/verify/unit/seed-loop.test.ts
  - packages/verify/unit/seeds.test.ts
  - tickets/1758/design.md
landed: 2026-12-13
domain:
  - Seed
  - "given: line"
  - seed run
  - makeSeedPort
  - chainOf
  - takenIf
  - seedPrompt
  - SeedLoopDeps
  - SeedEvent
  - seeds.log
  - placeholders (expand, paramRefusals)
  - parseSeedMd
  - seedPortOver
  - params call
summary: "A `given:` line now runs the named seed's `needs` chain top-down: one
  structured params call up front, then each seed's `taken-if:` runs with its
  chosen params and skips the seed if taken, otherwise the seed runs with those
  params. `{param:<name>}` is added to placeholders (undeclared names refused at
  read), params are shell-quoted in `taken-if:` commands, and `seeds.log` and
  `seed run` print the chain, params and took/skipped per seed. Decision: a seed
  is pre-checked only if it declares no params or its `taken-if:` names a
  `{param:}`; a seed that declares params but whose `taken-if:` ignores them
  always runs, because a parameterless check would answer for another line's
  data."
---

# #1758 feature(seed): a given: line runs its seed's needs from the top, params chosen once, each seed skipped when its taken-if holds

- [design.md](design.md)
