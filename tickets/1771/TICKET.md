---
ticket: 1771
title: "bug(cli): seed list and seed show draw ADR 0121's list of things through
  output.ts, and take --json"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.815137
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/cli.ts
  - apps/cli/src/commands.ts
  - apps/cli/src/output.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/output.test.ts
  - apps/cli/unit/seed-branch-cli.test.ts
  - apps/cli/unit/verify-seed.test.ts
  - doc/cli.json
  - doc/cli.md
  - tickets/1771/design.md
landed: 2026-12-14
domain:
  - thing / things renderer (apps/cli/src/output.ts)
  - keyValues
  - section / heading
  - seed list
  - seed show
  - Seed
  - seed taken check (taken-if / taken-when / exit)
  - recipeAndSeeds
  - verifySeed unknown-name answer
  - seed list --json document
  - seed show --json document
  - error document (unknown-seed, refused-seed, recipe, seeds-unreadable)
  - cli.ts seed commands
  - commands.ts seed usage
  - doc/cli.md
summary: 'Landed #1771: `seed list` and `seed show` now draw through a new
  `thing`/`things` list-of-things renderer in `output.ts`, which takes names,
  sentences and key/value pairs and knows nothing of seeds. Each seed is an
  accent name, a sentence and an aligned muted-key fact block, with a blank line
  between seeds, and `seed show` puts the SEED.md body last, verbatim, under its
  own heading. Both commands take `--json` (`command` "seed list" / "seed
  show"), and failures under `--json` return exit 2 with an error document.
  Decided that stderr callers pass an explicit `ink` (`paintOn(process.stderr)`)
  so no escape codes reach redirected output, and that params are flattened into
  facts rather than nested.'
---

# #1771 bug(cli): seed list and seed show draw ADR 0121's list of things through output.ts, and take --json

- [design.md](design.md)
