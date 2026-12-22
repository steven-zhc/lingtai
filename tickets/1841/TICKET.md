---
ticket: 1841
title: a filed tooling ticket's title is one plain lower-case sentence stating
  what the part should do
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.885085
  estimated: 0
  unpriced: 1
files:
  - packages/conductor/src/tooling-filing.ts
  - packages/conductor/unit/tooling-filing.test.ts
  - tickets/1841/design.md
landed: 2026-12-18
domain:
  - ToolingLine
  - toolingTitle
  - toolingBody
  - fileTooling
  - isSameFailure
  - held bug ticket
  - judge answer (read/expected)
summary: The title of a held bug ticket filed for a tooling line is now built
  from the judge's `expected` sentence instead of `read`, by a new exported pure
  function `toolingTitle(part, expected)` in `tooling-filing.ts`. It is scoped
  `fix(<part>):`, lower-cased unless the first word is an acronym or identifier,
  cut at a clause or whole-word boundary within 80 characters, and never
  ellipsized. The judge's answer shape is unchanged, and `isSameFailure` and the
  body marker are untouched, so existing filings keep their titles.
---

# #1841 a filed tooling ticket's title is one plain lower-case sentence stating what the part should do

- [design.md](design.md)
