---
ticket: 1809
title: "docs(concepts): the attempt diagram draws nine numbered steps on the
  line and the router proposed under them, unnumbered"
kind: documentation
mode: brief
attempts: 2
spend:
  reported: 7.478946
  estimated: 0
  unpriced: 2
files:
  - apps/site/unit/docs.test.ts
  - doc/concepts.md
  - doc/img/concepts.svg
  - doc/zh/concepts.md
  - tickets/1809/design.md
landed: 2026-12-15
domain:
  - attempt
  - step
  - router (proposed)
  - concepts page (en, zh)
  - concepts diagram (doc/img/concepts.svg)
  - ADR 0103
  - docs translation (zh concepts blob)
  - docs test (concepts word count and headings)
summary: "The attempt diagram and concepts page (English and Chinese) now show
  nine numbered steps on one line, with `proposed` drawn as an unnumbered router
  band beneath them, following ADR 0103 §1. The decision is that `proposed` is a
  router, not a step: the `Step` enum keeps its ten values, and only docs and
  one docs test change."
---

# #1809 docs(concepts): the attempt diagram draws nine numbered steps on the line and the router proposed under them, unnumbered

- [design.md](design.md)
