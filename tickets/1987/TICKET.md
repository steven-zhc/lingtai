---
ticket: 1987
title: Every prompt an eval measures is one exported pure function, with its
  text unchanged
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.209412
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/triage.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/index.ts
  - packages/conductor/src/pr-summary.ts
  - packages/conductor/src/ticket-file.ts
  - packages/conductor/src/triage.ts
  - packages/conductor/unit/prompt-builders.test.ts
  - packages/conductor/unit/triage.test.ts
  - packages/verify/src/index.ts
  - packages/verify/src/run.ts
  - packages/verify/src/seed-loop.ts
  - packages/verify/unit/prompt-builders.test.ts
  - tickets/1987/design.md
landed: 2026-12-29
domain:
  - PR summary
  - ticket file record
  - triage brief
  - acceptance runner prompts
  - seed params prompt
summary: Each of the five prompts an eval measures (PR summary, landed ticket
  record, triage, the acceptance runner's act/read/look/count/place calls, and
  seed params) is now built by one exported pure function, with the text
  unchanged byte for byte. The call sites only read inputs and pass the data in;
  optional parts are arguments, and triage takes a required `reading` argument
  rather than a default.
---

# #1987 Every prompt an eval measures is one exported pure function, with its text unchanged

- [design.md](design.md)
