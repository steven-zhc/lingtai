---
ticket: 1749
title: "docs: the documents name lingtai seed run, write, merge, drop and list
  instead of verify seed"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 1.122781
  estimated: 0
  unpriced: 1
files:
  - doc/README.md
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - doc/design/zh/acceptance-guide.md
  - doc/design/zh/e2e-acceptance.md
  - doc/milestone/0.17.0/acceptance-zh.md
  - doc/plugins/acceptance.md
  - doc/reference.md
  - tickets/1749/design.md
landed: 2026-12-12
domain:
  - seed commands (lingtai seed run, write, merge, drop, list)
  - verify init command
  - "ADR 0132 (acceptance: seed commands, §13)"
  - doc/README.md ADR index
  - doc/reference.md
  - doc/plugins/acceptance.md
  - doc/design/zh/acceptance-guide.md
  - doc/design/zh/e2e-acceptance.md
  - doc/milestone/0.17.0/acceptance-zh.md
  - doc/cli.md anchors (lingtai-seed, lingtai-verify)
summary: "The documents now name the seed commands as they exist after #1748:
  `verify seed` becomes `seed run`, `seed new` becomes `seed write`, and `seed
  merge`, `seed drop` and `seed list` are named where the commands are listed
  together. ADR 0132 §13 is edited in place with no history note, the
  `reference.md` link is split so `seed` points at `cli.md#lingtai-seed` and
  `verify init` stays on `cli.md#lingtai-verify`, and the generated `cli.md` and
  `cli.json` are not edited by hand."
---

# #1749 docs: the documents name lingtai seed run, write, merge, drop and list instead of verify seed

- [design.md](design.md)
