---
ticket: 1923
title: "add: the checks are written in the order they were typed, each named by
  its whole command"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.92251
  estimated: 0
  unpriced: 1
files:
  - apps/cli/unit/setup-build.test.ts
  - packages/setup/src/setup-build-actions.ts
  - packages/setup/unit/setup-build-actions.test.ts
  - tickets/1923/design.md
landed: 2026-12-20
domain:
  - steps.build
  - steps.prepared
  - run action
  - mergeRunActions
  - nameForCommand
  - typed check name
  - check order
  - keptNames
summary: Changed `mergeRunActions` so `steps.build` and `steps.prepared` keep
  their `run:` entries in the order the person typed them, carrying each matched
  entry's other fields (such as `timeout:`) to its new position, and removed the
  40-character cut in `nameForCommand` so a typed check is named by its whole
  command. The old 40-character cut test was replaced rather than kept alongside
  the new rule.
---

# #1923 add: the checks are written in the order they were typed, each named by its whole command

- [design.md](design.md)
