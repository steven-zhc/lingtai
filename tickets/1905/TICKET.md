---
ticket: 1905
title: "acceptance chapter: a LocalLibrary ticket's use cases become cases, run
  in a browser, and a red is judged line by line"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 4.961843
  estimated: 0
  unpriced: 3
files:
  - apps/site/unit/docs.test.ts
  - doc/acceptance.md
  - doc/img/acceptance-sentence.svg
  - tickets/1905/cases.md
  - tickets/1905/cases.steps.json
  - tickets/1905/design.md
landed: 2026-12-21
domain:
  - acceptance chapter (doc/acceptance.md)
  - acceptance-sentence.svg
  - docs site test (apps/site/unit/docs.test.ts)
  - LocalLibrary use case and cases
  - cases.steps.json
  - acceptance-red judge
  - verify run --env
  - "given: seed line"
  - sandbox.required recipe setting
  - "recipe acceptance lines (verify: web, judge: claude-code)"
summary: "Chapter 9 (doc/acceptance.md) was rewritten to teach acceptance with
  LocalLibrary's copy list instead of the retired bookstore do:/check: example,
  with the Express and Django variants in one choice block. It now says a red is
  judged line by line by a declared judge (code, cases, tooling, flaky), that
  verify run --env runs given: seeds, and that sandbox.required does not refuse
  a verify: step. The decision is to keep the page at 800 words or fewer, use
  fixed dates in the example cases, and redraw acceptance-sentence.svg with the
  LocalLibrary sentence."
---

# #1905 acceptance chapter: a LocalLibrary ticket's use cases become cases, run in a browser, and a red is judged line by line

- [design.md](design.md)
- [cases.md](cases.md)
