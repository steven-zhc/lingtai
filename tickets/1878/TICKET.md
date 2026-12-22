---
ticket: 1878
title: "seed: a seed is run: and taken-if:, called with params as environment
  variables and answering one JSON line; no model runs a seed"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 6.501407
  estimated: 0
  unpriced: 3
files:
  - apps/cli/assets/skills/write-seed/SKILL.md
  - apps/cli/src/commands.ts
  - apps/cli/src/seed-shell.ts
  - apps/cli/src/verify-init.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/seed-branch.test.ts
  - apps/cli/unit/seed-run.test.ts
  - apps/cli/unit/verify-init.test.ts
  - apps/cli/unit/verify-machine.test.ts
  - apps/cli/unit/verify-seed.test.ts
  - apps/site/unit/docs.test.ts
  - doc/cli.json
  - doc/cli.md
  - doc/plugins/verify.md
  - doc/reference.md
  - doc/seeds.md
  - doc/zh/seeds.md
  - e2e/seeds/attempt/SEED.md
  - e2e/seeds/landing/SEED.md
  - e2e/seeds/lib/answer.ts
  - e2e/seeds/lib/main.ts
  - e2e/seeds/lib/taken.ts
  - e2e/seeds/pr-history/SEED.md
  - e2e/seeds/pr-history/make.ts
  - e2e/seeds/project/SEED.md
  - e2e/seeds/ticket/SEED.md
  - e2e/seeds/wait/SEED.md
  - e2e/seeds/wait/wait.ts
  - e2e/unit/seeds.test.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/verify/src/environment.ts
  - packages/verify/src/index.ts
  - packages/verify/src/seed-answer.ts
  - packages/verify/src/seed-lint.ts
  - packages/verify/src/seed-loop.ts
  - packages/verify/src/seeds.ts
  - packages/verify/unit/seed-answer.test.ts
  - packages/verify/unit/seed-lint.test.ts
  - packages/verify/unit/seed-loop.test.ts
  - packages/verify/unit/seeds.test.ts
  - tickets/1878/design.md
landed: 2026-12-19
domain:
  - seed
  - SEED.md
  - "run:"
  - "taken-if:"
  - "taken-when:"
  - "seed answer (JSON line: taken / made / is_error)"
  - seed loop (packages/verify seed-loop)
  - seed reader (packages/verify seeds.ts)
  - SeedShell / seed-shell (apps/cli)
  - SeedNotTaken
  - SeedFailed
  - write-seed skill
  - Lingtai's six seeds (attempt, landing, lib, pr-history, project, ticket,
    wait)
  - seed lint (namesAParam and quote lint removed)
summary: "A seed is now two commands declared in its SEED.md frontmatter, `run:`
  and `taken-if:`, called by Lingtai with each param as an environment variable.
  Each answers one JSON line (`taken`, `made`, or `is_error`), so no model runs
  a seed and every `taken-if:` is a pre-check. The decision is that `is_error`
  stops the line as not taken and is never read as `taken: false`, with no
  compatibility branch for the old format."
---

# #1878 seed: a seed is run: and taken-if:, called with params as environment variables and answering one JSON line; no model runs a seed

- [design.md](design.md)
