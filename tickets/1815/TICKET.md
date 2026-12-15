---
ticket: 1815
title: "bug(seed): the params call tells the model to fill every param, so the
  attempt seed is given both until and red and its check refuses"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.189751
  estimated: 0
  unpriced: 2
files:
  - packages/verify/src/seed-loop.ts
  - packages/verify/unit/seed-loop.test.ts
  - tickets/1815/design.md
landed: 2026-12-15
domain:
  - paramsPrompt
  - seed params
  - params call
  - attempt seed
  - seed-loop unit test
summary: The params prompt (`paramsPrompt` in packages/verify/src/seed-loop.ts)
  no longer tells the model to choose a value for every param. It now says a
  param the sentence does not call for, or one whose description says it is used
  instead of another, is left empty (""). The decision was to change only that
  prompt line, with no schema exclusivity, no reshaping of the attempt seed's
  until/red params, and no retry, and to add a unit test in seed-loop.test.ts
  that holds the wording and shows the check expanded with --until ''.
---

# #1815 bug(seed): the params call tells the model to fill every param, so the attempt seed is given both until and red and its check refuses

- [design.md](design.md)
