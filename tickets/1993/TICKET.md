---
ticket: 1993
title: "verify: one list says what acceptance can check, and every entry is off"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.84917
  estimated: 0
  unpriced: 2
files:
  - packages/verify/src/abilities.ts
  - packages/verify/src/index.ts
  - packages/verify/src/ports.ts
  - packages/verify/unit/abilities.test.ts
  - tickets/1993/design.md
landed: 2026-12-30
domain:
  - ABILITIES
  - abilityOf
  - promptIdOf
  - measured
  - STEP_MODEL
  - LOOK_MODEL
summary: "Added `packages/verify/src/abilities.ts`, a data list (`ABILITIES`) of
  the ten acceptance abilities and actions, each with its checks, limits, slots,
  examples, asked prompts and models, and `use: 'off'`, plus `abilityOf`,
  `promptIdOf` and `measured`, exported from the package index. `STEP_MODEL` and
  `LOOK_MODEL` now hold full model names (`claude-haiku-5-5`,
  `claude-sonnet-5-6`), and every entry starts off because nothing reads the
  list yet, so the runner, translation and prompts are unchanged."
---

# #1993 verify: one list says what acceptance can check, and every entry is off

- [design.md](design.md)
