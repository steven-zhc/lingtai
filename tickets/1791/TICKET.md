---
ticket: 1791
title: "fix(cli): end replay draws its items inside a section, and its refusal
  carries ✗"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 0.967756
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/end.ts
  - apps/cli/unit/end-replay-layout.test.ts
  - tickets/1791/design.md
landed: 2026-12-15
domain:
  - end replay command
  - end.ts
  - output.ts section/under/heading renderer
  - symbol.fail / paint
  - no-GitHub-App refusal
  - EndActionsResolved event
  - end-replay-layout unit test
summary: Fixed the layout of `lingtai end replay` so its item lines and count
  sit two columns under the heading and its no-App refusal carries a `✗`, with
  all indentation and colour coming from `output.ts`. The decision was to stream
  each item line through `under()` as it is logged instead of buffering them
  into one `section(...)` call at the end, so long replays still show progress
  and lines already done stay visible if the user interrupts.
---

# #1791 fix(cli): end replay draws its items inside a section, and its refusal carries ✗

- [design.md](design.md)
