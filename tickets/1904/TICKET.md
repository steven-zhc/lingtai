---
ticket: 1904
title: "plugins/acceptance: the cases are sentences translated once into steps,
  and a rewrite after a red is the cases agent's, quoting the ticket"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 2.593861
  estimated: 0
  unpriced: 2
files:
  - doc/plugins/acceptance.md
  - tickets/1904/design.md
landed: 2026-12-21
domain:
  - acceptance plugin
  - cases.md
  - cases.steps.json
  - verify.cases
  - cases agent
  - coverage check
  - design seeds list
summary: "The acceptance plugin page was rewritten to describe the 0.17
  behaviour: cases are plain sentences in `<ticket folder>/cases.md`, translated
  into `cases.steps.json` by a small-model check that now fails the step rather
  than skipping it, and a coverage check and seeds list are documented. After a
  red, the cases agent may change only the lines it is given, each edit quoting
  the ticket, and `verify.cases` is refused. The page was rebuilt from the
  template under the 120-line budget, with file:line citations instead of ADR
  numbers."
---

# #1904 plugins/acceptance: the cases are sentences translated once into steps, and a rewrite after a red is the cases agent's, quoting the ticket

- [design.md](design.md)
