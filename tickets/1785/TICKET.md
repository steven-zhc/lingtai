---
ticket: 1785
title: "fix(cli): start-new-attempt's verdicts name #n and put the command to
  run in next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.196996
  estimated: 0
  unpriced: 1
files:
  - apps/cli/integration/start-new-attempt.test.ts
  - apps/cli/src/start-new-attempt.ts
  - apps/cli/unit/start-new-attempt-outcome.test.ts
  - tickets/1785/design.md
landed: 2026-12-15
domain:
  - start-new-attempt command
  - Verdict
  - ticket
  - project
  - conductor refusal (not-blocked)
  - no-project refusal
  - close.ts helpers (noProject, asIssue)
summary: "`lingtai start-new-attempt` now shows tickets as `#n` instead of the
  stream id, and its no-project refusal puts `lingtai add <owner>/<repo>` in the
  closing `next:` instead of the prose. The fix reuses the `noProject` and
  `asIssue` helpers from `close.ts` and changes only what this command passes to
  the shared verdict renderer, which stays untouched. `--json` keeps its
  `ticketId` field, and the integration assertion moves from the stream id to
  `#n`."
---

# #1785 fix(cli): start-new-attempt's verdicts name #n and put the command to run in next:

- [design.md](design.md)
