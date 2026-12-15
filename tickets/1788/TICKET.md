---
ticket: 1788
title: "fix(cli): ticket list indents its table in a section, and every ticket
  refusal goes through refuse()"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.152592
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/ticket.ts
  - apps/cli/unit/layout-624.test.ts
  - apps/cli/unit/ticket.test.ts
  - tickets/1788/design.md
landed: 2026-12-15
domain:
  - ticket list
  - renderTicketList
  - ticket close
  - ticket new
  - ticket edit
  - refuse()
  - TicketRefusal
  - section()
  - table()
summary: "`ticket list` now draws its table inside `section(project, …)`, with
  the column budget reduced by 2 for the indent, matching `pr.ts`. Every ticket
  refusal (`ticket close`, `new`, `edit`) goes through `refuse()`, which takes a
  bare string as well as a `TicketRefusal`, so it prints `✗`. The
  `TicketRefusal` code union stays closed because `--json` only exists for
  `ticket list`."
---

# #1788 fix(cli): ticket list indents its table in a section, and every ticket refusal goes through refuse()

- [design.md](design.md)
