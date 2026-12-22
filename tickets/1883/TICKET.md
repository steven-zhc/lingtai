---
ticket: 1883
title: a seed's acceptance failure is filed as the project's own seed to fix,
  naming it and how to try it, not as Lingtai's tooling
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.987047
  estimated: 0
  unpriced: 2
files:
  - packages/actions/unit/verify-action-blocked.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/tooling-filing.ts
  - packages/conductor/unit/tooling-filing.test.ts
  - packages/domain/src/blocked-line.ts
  - packages/domain/unit/blocked-line-words.test.ts
  - packages/domain/unit/pr-description-acceptance.test.ts
  - tickets/1883/design.md
landed: 2026-12-20
domain:
  - BlockedLine
  - ToolingLine
  - seed
  - acceptance ticket
  - PR line
summary: "A seed's acceptance failure is now filed as the project's own seed:
  the held ticket gets a seed body that names the seed at fault (found from the
  nearest `[<seed> run|taken-if] $` line above the quote), its directory, what
  it answered, a `lingtai seed run --name … --here` try command, and a Done-when
  with no `pnpm` command. The PR line reads \"blocked by the project's seed
  `<name>`\". Translation and runner tickets keep the generic body, and
  `isSameFailure` still matches tickets opened with the old body."
---

# #1883 a seed's acceptance failure is filed as the project's own seed to fix, naming it and how to try it, not as Lingtai's tooling

- [design.md](design.md)
