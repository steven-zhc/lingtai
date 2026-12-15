---
ticket: 1780
title: "fix(cli): answer's verdicts name #n and put the command to run in next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.139641
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/answer-questions.ts
  - apps/cli/src/ask.ts
  - apps/cli/unit/answer-verdict.test.ts
  - tickets/1780/design.md
landed: 2026-12-14
domain:
  - answer command
  - verdict
  - ticket
  - project
  - forPerson
  - noProject
  - answer-questions
  - ask
summary: The `answer` command now puts every command it names into the verdict's
  closing `next:` line and shows the ticket as `#n` instead of its stream id. A
  CLI-edge pass, `forPerson`, sets the subject to `#n`, moves the
  `start-new-attempt` command out of the detail, and the shared `noProject`
  constructor makes both answer paths refuse a missing project the same way. The
  shared verdict renderer and the conductor's sentences are unchanged, so
  `--json` keeps its fields.
---

# #1780 fix(cli): answer's verdicts name #n and put the command to run in next:

- [design.md](design.md)
