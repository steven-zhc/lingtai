---
ticket: 1748
title: "feat(cli): seeds have their own command — lingtai seed run, write,
  merge, drop and list"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.567176
  estimated: 0
  unpriced: 1
files:
  - apps/cli/assets/skills/write-seed/SKILL.md
  - apps/cli/src/clean.ts
  - apps/cli/src/cli.ts
  - apps/cli/src/commands.ts
  - apps/cli/src/seed-branch-live.ts
  - apps/cli/src/seed-branch.ts
  - apps/cli/src/seed-port.ts
  - apps/cli/src/verify-init.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/src/verify.ts
  - apps/cli/src/write-seed-skill.ts
  - apps/cli/unit/clean.test.ts
  - apps/cli/unit/help.test.ts
  - apps/cli/unit/seed-branch-cli.test.ts
  - apps/cli/unit/seed-branch.test.ts
  - apps/cli/unit/verify-seed.test.ts
  - apps/release/src/binary.ts
  - apps/release/src/build.ts
  - doc/cli.json
  - doc/cli.md
  - packages/actions/src/acceptance-action.ts
  - packages/actions/unit/acceptance-action.test.ts
  - tickets/1748/design.md
landed: 2026-12-12
domain:
  - seed command
  - verify command
  - seed run
  - seed write
  - seed merge
  - seed drop
  - seed list
  - write-seed skill
  - acceptance-action missing-test-data remedy
  - doc/cli.json
  - doc/cli.md
summary: Moved seed commands out of `lingtai verify seed` into a top-level
  `lingtai seed` with `run`, `write` (formerly `new`), `merge`, `drop` and a new
  `list`, and removed the old spelling with no alias or deprecation notice.
  `seed list` reads seeds from each `SEED.md` through the recipe's
  `verify.seeds` without requiring an environment, and every string, the
  write-seed skill, and the generated CLI docs were updated to the new names.
---

# #1748 feat(cli): seeds have their own command — lingtai seed run, write, merge, drop and list

- [design.md](design.md)
