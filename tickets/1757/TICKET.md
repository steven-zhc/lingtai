---
ticket: 1757
title: "feature(seed): SEED.md declares needs, and a seed whose needs name no
  seed, form a cycle or name a seed without taken-if is refused"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.117806
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/commands.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/verify-seed.test.ts
  - doc/cli.json
  - doc/cli.md
  - packages/verify/src/seeds.ts
  - packages/verify/unit/seed-loop.test.ts
  - packages/verify/unit/seeds.test.ts
  - tickets/1757/design.md
landed: 2026-12-13
domain:
  - SEED.md
  - seed
  - needs
  - Seed
  - parseSeedMd
  - readSeeds
  - RefusedSeed
  - seed list
  - seed show
  - taken-if
summary: "SEED.md frontmatter now accepts `needs: [<seed>, …]`. `parseSeedMd`
  checks its shape, and `readSeeds` refuses, with a reason, any seed whose needs
  name no seed, need a refused seed (cascading), need a seed that does not end
  in `taken-if:`, or form a cycle (every member refused). `seed list` and `seed
  show` print needs. Nothing runs a chain yet; the decision is that refusal is
  reported with its reason, not silently dropped."
---

# #1757 feature(seed): SEED.md declares needs, and a seed whose needs name no seed, form a cycle or name a seed without taken-if is refused

- [design.md](design.md)
