---
ticket: 1784
title: "fix(cli): redo-step's verdicts name #n and put the command to run in next:"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.487431
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/redo-step.ts
  - apps/cli/unit/redo-step-verdict.test.ts
  - tickets/1784/design.md
landed: 2026-12-15
domain:
  - redo-step command
  - redo-step verdict (subject, detail, next)
  - asRedoIssue
  - close asIssue (reused, unchanged)
  - redo-step-verdict unit test
  - --json output of redo-step
summary: "`redo-step` now renders its verdicts with `#n` as the subject and in
  the details, instead of the conductor's stream id, by running the answer
  through a new pure `asRedoIssue` that reuses close's `asIssue`. The commands
  it previously put in prose (`unscheduled`, and the retired `requeue` for
  `no-rerun-head` and ref-`stale`) are cut from the detail and set as the
  closing `next:` (`lingtai redo-step … --issue <n>`, or `lingtai
  start-new-attempt … --issue <n>`), with `--json` keeping `ticketId` and the
  other fields unchanged; `verdict.ts`, `output.ts` and `resolve-wait.ts` are
  untouched."
---

# #1784 fix(cli): redo-step's verdicts name #n and put the command to run in next:

- [design.md](design.md)
