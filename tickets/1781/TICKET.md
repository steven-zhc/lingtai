---
ticket: 1781
title: "fix(cli): ask's verdicts name #n and put the command to run in next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 2.035603
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/ask.ts
  - apps/cli/unit/ask-verdict.test.ts
  - tickets/1781/design.md
landed: 2026-12-14
domain:
  - ask command
  - verdict renderer (renderVerdict)
  - Answered outcome
  - verdict detail
  - verdict next line
  - "ticket (issue #n)"
  - ticket stream id (ticketId)
  - subject
  - conductor ask outcome
  - not-a-question outcome
  - verdictJson
  - output.ts layout helpers
summary: "`lingtai ask` and `answer` now show the ticket as `#n` instead of its
  stream id, and every command the outcome names is the closing `next:` line
  instead of text inside the detail. A new pure step, `toldAsIssue` in
  `apps/cli/src/ask.ts`, rewrites each `Answered` from `decide` before the
  existing verdict renderer draws it; the renderer, the conductor, and `--json`
  field names are unchanged, and tests in `apps/cli/unit/ask-verdict.test.ts`
  pin the new layout."
---

# #1781 fix(cli): ask's verdicts name #n and put the command to run in next:

- [design.md](design.md)
