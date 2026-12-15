---
ticket: 1779
title: "fix(cli): approve's verdicts name #n and put the command to run in next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.343136
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/approve.ts
  - apps/cli/unit/approve-outcome.test.ts
  - tickets/1779/design.md
landed: 2026-12-14
domain:
  - approve command
  - no-project refusal
  - verdict next line
  - noProject builder
  - approve outcome tests
  - ticket 1779 design note
summary: The approve command's no-project refusal now puts `lingtai add
  <owner>/<repo>` in the verdict's closing `next:` line instead of inside the
  detail prose. The refusal is built by a small exported `noProject` function in
  approve.ts, and the renderer (verdict.ts, output.ts) is unchanged. The same
  string in six other commands and the followApproval sentences were left alone,
  since ADR 0121 §5 writes those out and other commands have their own tickets.
---

# #1779 fix(cli): approve's verdicts name #n and put the command to run in next:

- [design.md](design.md)
