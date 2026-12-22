---
ticket: 1917
title: tickets chapter says how to write use cases a browser can check, with a
  LocalLibrary example
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 1.190924
  estimated: 0
  unpriced: 1
files:
  - doc/tickets.md
  - tickets/1917/design.md
landed: 2026-12-21
domain:
  - ticket
  - use case
  - ticket kind (spec / brief / bug)
  - acceptance
  - tickets chapter (doc/tickets.md)
  - acceptance chapter (doc/acceptance.md)
  - LocalLibrary example
summary: "Chapter 5 of doc/tickets.md now explains how to write a `## Use cases`
  section that a browser can check: each case states what a person does on a
  page and what they see, quotes the page's words, and has one thing per
  sentence, with no step lines (`given:`/`do:`/`check:`/`look:`), since the
  cases agent writes those. It also explains that a `feature` ticket with use
  cases is `spec`, which does not land red, and without them is `brief`, which
  lands with \"acceptance not passed\" when the recipe enables acceptance. The
  passage includes one LocalLibrary example and links chapter 9
  (doc/acceptance.md). Decision: the page stays under 800 words, and the
  existing `orders` example is kept."
---

# #1917 tickets chapter says how to write use cases a browser can check, with a LocalLibrary example

- [design.md](design.md)
