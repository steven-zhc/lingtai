---
ticket: 1889
title: seed run --here names the checkout its seeds are read from, not the
  process's directory
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.827766
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/seed-run.ts
  - apps/cli/unit/seed-run.test.ts
  - tickets/1889/design.md
landed: 2026-12-20
domain:
  - seedRun
  - seed run --here branch
  - verifySeed
  - seedParts.recipe
  - checkout log line
  - seed-run unit test
  - "design note #1889"
summary: "`seed run --here` now prints its `checkout:` line with the root that
  `verifySeed` reads (`options.root ?? facts.root`) instead of `process.cwd()`,
  which under pnpm is Lingtai's own directory. The decision was to keep the fix
  in `seedRun`'s `--here` branch by wrapping `seedParts.recipe` so the logged
  value is the one `verifySeed` receives, rather than adding a second root
  resolution or a `--here` branch inside the shared `verifySeed`; a unit test
  covers a caller root that differs from `process.cwd()`."
---

# #1889 seed run --here names the checkout its seeds are read from, not the process's directory

- [design.md](design.md)
