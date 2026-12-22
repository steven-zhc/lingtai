---
ticket: 1834
title: "acceptance: one cases sentence may translate into several steps, a check
  takes `!=`, and a translation the check cannot read names its line"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.84625
  estimated: 0
  unpriced: 2
files:
  - apps/cli/integration/steps-file.test.ts
  - packages/actions/src/acceptance-action.ts
  - packages/actions/src/index.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/conductor/src/pr.ts
  - packages/conductor/unit/answer-schemas.test.ts
  - packages/verify/src/cases.ts
  - packages/verify/src/index.ts
  - packages/verify/src/run.ts
  - packages/verify/src/translation.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1834/design.md
landed: 2026-12-17
domain:
  - StepEntry
  - TranslatedStep
  - Translation
  - CheckOp
  - Step
  - Cases
  - Use case
  - PR body
summary: The acceptance form check may now translate one cases sentence into
  several ordered steps, one per assertion, so a sentence like "is not red and
  does not say Overdue" no longer makes the whole answer unreadable. `!=` is
  added to the check grammar, and a line the check cannot translate is refused
  by number and text instead of failing the whole answer. A split is stored as a
  `steps` list on its entry, and one-step entries keep their old shape so
  existing files still read, resolve and run unchanged.
---

# #1834 acceptance: one cases sentence may translate into several steps, a check takes `!=`, and a translation the check cannot read names its line

- [design.md](design.md)
