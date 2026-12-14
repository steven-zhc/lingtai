---
ticket: 1760
title: "feature(seed): the write-seed skill writes one kind of data per seed,
  adds a param before a seed, and declares needs"
kind: feature
mode: brief
attempts: 2
spend:
  reported: 4.804014
  estimated: 0
  unpriced: 5
files:
  - apps/cli/assets/skills/write-seed/SKILL.md
  - apps/cli/src/seed-branch.ts
  - apps/cli/unit/seed-branch.test.ts
  - tickets/1760/design.md
landed: 2026-12-13
domain:
  - write-seed skill
  - SEED.md
  - seed
  - param
  - needs
  - taken-if
  - seed write brief
summary: The write-seed skill and the `seed write` brief now say that a seed is
  one kind of data, named after that kind. A new state is added as a param to
  the existing seed for that kind, and a new seed is written only for a kind no
  seed makes. A new seed declares `needs`, never makes its parent, and has a
  `taken-if:` that checks the data its `{param:…}` names. The brief asks for one
  seed directory for the lowest kind of data the sentence needs. This follows
  ADR 0132 §13; the `needs` runner (ADR 0132 §12) stays out of scope.
---

# #1760 feature(seed): the write-seed skill writes one kind of data per seed, adds a param before a seed, and declares needs

- [design.md](design.md)
