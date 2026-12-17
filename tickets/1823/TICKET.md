---
ticket: 1823
title: "seeds: a param may be optional (name?:) or one of alternatives
  (one-of:), and the params call leaves it empty rather than writing none"
kind: bug
mode: brief
attempts: 2
spend:
  reported: 6.670302
  estimated: 0
  unpriced: 2
files:
  - apps/cli/assets/skills/write-seed/SKILL.md
  - apps/cli/src/commands.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/verify-seed.test.ts
  - doc/cli.json
  - doc/cli.md
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - e2e/seeds/attempt/SEED.md
  - e2e/seeds/pr-history/SEED.md
  - e2e/seeds/ticket/SEED.md
  - packages/verify/src/seed-loop.ts
  - packages/verify/src/seeds.ts
  - packages/verify/unit/seed-loop.test.ts
  - packages/verify/unit/seeds.test.ts
  - tickets/1823/design.md
landed: 2026-12-17
domain:
  - Seed
  - parseSeedMd
  - Seed.params
  - asParams
  - paramsPrompt
  - verify-seed CLI
  - write-seed skill
  - pr-history seed
  - ticket seed
  - attempt seed
  - ADR 0132
summary: "A seed param may now be marked optional (`name?:`) or as one of
  alternatives (`one-of: [a, b]`). The params call leaves an optional param
  empty rather than writing a stand-in like `none`, and an answer that sets two
  params of one `one-of` is refused, with the markers carried on `Seed` as
  separate `optional` and `oneOf` fields so `params` stays keyed by bare name."
---

# #1823 seeds: a param may be optional (name?:) or one of alternatives (one-of:), and the params call leaves it empty rather than writing none

- [design.md](design.md)
