---
ticket: 1783
title: "fix(cli): fix-refusal's verdicts name #n and put the command to run in next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.277631
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/fix-refusal.ts
  - apps/cli/unit/answer-cli.test.ts
  - apps/cli/unit/fix-refusal.test.ts
  - tickets/1783/design.md
landed: 2026-12-15
domain:
  - fix-refusal command
  - forAPerson
  - fixRefusalVerdict
  - verdict subject
  - verdict detail
  - "next: line"
  - ticketId (--json)
  - extra.unscheduled
  - answer-cli test
  - fix-refusal test
summary: "#1783 made `lingtai fix-refusal` name tickets as `#n` instead of the
  stream id, and put the rerun command in the closing `next:` line rather than
  in the prose. A single exported shaping function, `forAPerson`, sets `subject:
  '#n'` and rewrites the detail on every return path, following `approve`;
  `verdict.ts` and `output.ts` are unchanged, and `--json` keeps `ticketId` and
  its other fields."
---

# #1783 fix(cli): fix-refusal's verdicts name #n and put the command to run in next:

- [design.md](design.md)
