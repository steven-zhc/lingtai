---
ticket: 1754
title: "feature(seed): lingtai seed show <name> prints one seed — its params,
  its SEED.md body and how it is checked"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 1.379028
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/cli.ts
  - apps/cli/src/commands.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/verify-seed.test.ts
  - doc/cli.json
  - doc/cli.md
  - tickets/1754/design.md
landed: 2026-12-13
domain:
  - seed
  - seed show
  - seed list
  - seed run
  - Seed
  - SeedFiles
  - RefusedSeed
  - readSeeds
  - SEED.md
  - recipe
  - params
  - taken
  - CLI command (apps/cli/src/cli.ts, commands.ts)
  - doc/cli.json and doc/cli.md
summary: "Adds `lingtai seed show <name> [--project <p>]`, a sixth verb under
  `seed` that prints one seed's name, dir, description, params, its
  taken-if/taken-when/taken line, and the SEED.md body, reading through the same
  `readSeeds` as `seed list`/`seed run`. Decision: extract shared pieces (param
  lines, name lookup, recipe-then-read prefix) out of `verify-seed.ts` so
  nothing is duplicated, and answer unknown and refused names exactly as `seed
  run --name` does (exit 2; refused is never reported as unknown). `seed list`
  and `seed run` output must not change."
---

# #1754 feature(seed): lingtai seed show <name> prints one seed — its params, its SEED.md body and how it is checked

- [design.md](design.md)
