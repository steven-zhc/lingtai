---
ticket: 1761
title: "documentation: seeds are one kind of data each, with needs, and a given:
  line runs the chain"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 3.96481
  estimated: 0
  unpriced: 3
files:
  - doc/README.md
  - doc/design/zh/acceptance-guide.md
  - doc/design/zh/e2e-acceptance.md
  - doc/milestone/0.17.0/acceptance-zh.md
  - doc/plugins/acceptance.md
  - doc/plugins/verify.md
  - doc/reference.md
  - e2e/example.md
  - tickets/1761/design.md
landed: 2026-12-14
domain:
  - seed
  - project seed
  - ticket seed
  - attempt seed
  - pr-history seed
  - needs
  - params
  - taken-if
  - "given: line"
  - chain
  - "{param:} placeholder"
  - seed list
  - seed show
  - seed run
  - seed write
  - acceptance case
  - verify.example
  - ADR 0132
summary: "Documentation now describes seeds as the ADR 0132 §12–§13 shape: each
  seed is one kind of data with its state in params, names its `needs`, and a
  `given:` line runs the seed's chain, skipping any step whose data already
  exists with those params. The seed-describing pages (EN and ZH),
  `doc/reference.md`, `e2e/example.md` and the 0.17.0 acceptance script were
  updated to match, and the acceptance script's seed step now tests extending an
  existing seed (`seed write` adds a param) instead of writing a new one. The
  diff was not checked by running `pnpm test` or `pnpm lint` here."
---

# #1761 documentation: seeds are one kind of data each, with needs, and a given: line runs the chain

- [design.md](design.md)
