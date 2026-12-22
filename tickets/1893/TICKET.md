---
ticket: 1893
title: "checks-and-spend: a verify: at build is decided by code, judged line by
  line when red, and runs on the host"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 0.670716
  estimated: 0
  unpriced: 1
files:
  - doc/checks-and-spend.md
  - tickets/1893/design.md
landed: 2026-12-21
domain:
  - checks-and-spend chapter
  - "verify: check"
  - acceptance-red failure
  - judge
  - sandbox.required
summary: "The `verify:` paragraph in doc/checks-and-spend.md was rewritten to
  say that a model finds the element and code compares the value, that a red is
  judged line by line by the recipe's judge or answered as an ordinary red where
  none is declared, and that the check runs on the host, so `sandbox.required:
  true` does not refuse it. The decision was to change only that one paragraph,
  keep its links and the environment-failure clause, and add one sentence on
  cost, staying within the page's word-count limits."
---

# #1893 checks-and-spend: a verify: at build is decided by code, judged line by line when red, and runs on the host

- [design.md](design.md)
