---
ticket: 1886
title: a red trial build in add says the list is a guess, what a red usually
  means, where to add the missing step, and what keeping it costs
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.519044
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/setup-build.ts
  - apps/cli/unit/setup-build.test.ts
  - packages/setup/src/project-list.ts
  - packages/setup/unit/project-list.test.ts
  - tickets/1886/design.md
landed: 2026-12-20
domain:
  - lingtai add
  - trial build
  - build list
  - tryTheBuild
  - keep choice (project list)
  - build gate (ticket build)
summary: "When `lingtai add`'s trial build is red, the person now sees a
  paragraph under the failed checks saying the list is a guess from the
  project's files (or given by flag), that a red usually means a project setup
  step is missing, and that *edit* is where to add it before the failing check.
  The cost of *keep* (every ticket's `build` starts red and its fix rounds go on
  a failure the change did not cause) is appended after the question's choices
  and to the *keep* line, with the question's prefix unchanged. Text only: no
  change to the choices, the flow, or what is written, and no framework is
  named."
---

# #1886 a red trial build in add says the list is a guess, what a red usually means, where to add the missing step, and what keeping it costs

- [design.md](design.md)
