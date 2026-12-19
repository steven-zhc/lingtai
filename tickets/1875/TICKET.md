---
ticket: 1875
title: "seed: a kind that repeats gets a param that tells one from another, and
  seed write tries it twice"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 3.093143
  estimated: 0
  unpriced: 2
files:
  - apps/cli/assets/skills/write-seed/SKILL.md
  - apps/cli/src/seed-branch-live.ts
  - apps/cli/src/seed-branch.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/seed-branch.test.ts
  - apps/cli/unit/verify-seed.test.ts
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/verify/src/seeds.ts
  - packages/verify/unit/seed-loop.test.ts
  - packages/verify/unit/seeds.test.ts
  - tickets/1875/design.md
landed: 2026-12-19
domain:
  - Seed
  - Param
  - Repeats key
  - Taken-if check
  - Use case
  - Seed write
  - Write-seed skill
  - ADR 0132
summary: "A seed for a kind that legitimately repeats now declares a `repeats:
  <param>` frontmatter key naming the param that tells one row from another, and
  the write-seed skill (§8) explains when to use it. `seed write` builds a
  second `given:` step in the same use case with that param changed and fails
  the seed if the check skips it, so an unsatisfiable `taken-if:` is caught
  while the seed is written rather than at acceptance. The decision was to mark
  repeatability in frontmatter, not infer it from the description's wording."
---

# #1875 seed: a kind that repeats gets a param that tells one from another, and seed write tries it twice

- [design.md](design.md)
