---
ticket: 1892
title: the cases agent's file starts with its own heading, not the example's "#
  Example cases"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.387546
  estimated: 0
  unpriced: 1
files:
  - packages/actions/src/acceptance-action.ts
  - packages/actions/unit/acceptance-action.test.ts
  - tickets/1892/design.md
landed: 2026-12-20
domain:
  - cases agent
  - cases file
  - example cases file
  - acceptance action
  - withoutExampleTitle helper
  - cases agent prompt
summary: The cases agent's committed cases file no longer starts with the
  example's copied "# Example cases" title, which the agent had been copying
  from the example it was told to follow. The decision is to strip that title in
  code, via a pure withoutExampleTitle helper applied to both cases-answer call
  sites before parsing, and to add one sentence to the cases agent's prompt. The
  parser and the fix-round path are unchanged, so already-landed files still
  parse.
---

# #1892 the cases agent's file starts with its own heading, not the example's "# Example cases"

- [design.md](design.md)
