---
ticket: 1847
title: "docs: ADR 0132 §7, ADR 0108 §13 and the acceptance guide say what
  free-text checks, a red base and verify run --env do"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 1.62503
  estimated: 0
  unpriced: 1
files:
  - doc/decisions/0108-a-refusal-buys-a-round.md
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - doc/design/zh/acceptance-guide.md
  - tickets/1847/design.md
landed: 2026-12-18
domain:
  - ADR 0132
  - ADR 0108
  - acceptance guide
  - verify run --env
  - red base
summary: "Brought ADR 0132 §2 and §7, ADR 0108 §13 and the Chinese acceptance
  guide up to what #1834, #1837 and #1839 do: the value check takes `!=`, one
  sentence may split into several ordered steps, a red base's ticket returns by
  itself when the base moves or the build command changes, and `verify run
  --env` runs `given:` seeds. Decision: edit the three documents in place,
  citing the deciding ticket on each rule, with no superseding ADR."
---

# #1847 docs: ADR 0132 §7, ADR 0108 §13 and the acceptance guide say what free-text checks, a red base and verify run --env do

- [design.md](design.md)
