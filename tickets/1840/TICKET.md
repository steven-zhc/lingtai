---
ticket: 1840
title: an acceptance-red fix brief and the judge's evidence name the commit
  acceptance ran on
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.736201
  estimated: 0
  unpriced: 2
files:
  - packages/conductor/src/attempt-steps.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/fix.ts
  - packages/conductor/src/judge-agent.ts
  - packages/conductor/unit/a-judge-answers-acceptance-red-by-line.test.ts
  - packages/conductor/unit/a-judge-rules-once-more-on-a-dispute.test.ts
  - packages/conductor/unit/fix.test.ts
  - packages/conductor/unit/last-ended-built-by-verify.test.ts
  - packages/domain/src/action.ts
  - tickets/1840/design.md
landed: 2026-12-18
domain:
  - StepEnded
  - StepOutcome
  - verify action (ActionBase.onSha)
  - fixBriefParts
  - AcceptanceMaterial
  - Judging
  - acceptance-red judge prompt
summary: The acceptance-red fix brief and the acceptance-red judge's prompt now
  name, on one plain-text line, the commit acceptance ran on. The sha is read
  from the attempt's existing `StepEnded` log at prompt-build time through a
  pure helper in `packages/domain/src/action.ts`, so no new event or field is
  added, `SentBack` and `Judging` are unchanged, and no line is printed when the
  sha is empty or the read fails.
---

# #1840 an acceptance-red fix brief and the judge's evidence name the commit acceptance ran on

- [design.md](design.md)
