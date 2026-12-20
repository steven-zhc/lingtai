---
ticket: 1920
title: "build: a red-then-green `node --test` check names its failing tests, so
  the flaky rule can let it through as it does vitest's"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 3.229449
  estimated: 0
  unpriced: 4
files:
  - packages/actions/src/process-action.ts
  - packages/conductor/src/flaky-port.ts
  - packages/conductor/unit/flaky-port.test.ts
  - packages/domain/src/failure/flaky.ts
  - packages/domain/src/failure/tests.ts
  - packages/domain/unit/node-failing-tests.test.ts
  - tickets/1920/design.md
landed: 2026-12-20
domain:
  - flaky rule (0108 §17)
  - failingTestsOf
  - node --test spec-reporter failure section
  - flakyVerdict
  - FlakyAsk
  - FlakyInput
  - flakyPortOf
  - backlog key
  - failing-test naming
summary: The flaky rule can now name failing tests from `node --test`'s
  spec-reporter failure section as `<file> > <name>`, so a red-then-green Node
  check is judged like a vitest one instead of always refused. The reader
  returns null, which is red, unless it can account for every failure (the
  summary count is present and there are at least that many blocks), and it
  makes paths relative to the check's working directory, which is passed through
  `FlakyAsk` and `FlakyInput`.
---

# #1920 build: a red-then-green `node --test` check names its failing tests, so the flaky rule can let it through as it does vitest's

- [design.md](design.md)
