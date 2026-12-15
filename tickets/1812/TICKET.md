---
ticket: 1812
title: "bug(acceptance): a person's answer that the cases change goes to the
  implementer, who may not edit them, instead of the cases agent"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 5.650669
  estimated: 0
  unpriced: 3
files:
  - apps/board/test/visual-waiting.ts
  - apps/board/unit/triage-band.test.tsx
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/actions/src/acceptance-action.ts
  - packages/actions/src/action.ts
  - packages/actions/src/case-review.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/keep-port.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/src/triage.ts
  - packages/conductor/unit/a-judge-answers-a-cause.test.ts
  - packages/conductor/unit/discuss.test.ts
  - packages/conductor/unit/keep-port.test.ts
  - packages/conductor/unit/run-attempt.test.ts
  - packages/domain/src/action.ts
  - packages/domain/src/proposal.ts
  - packages/domain/src/wait.ts
  - packages/domain/unit/answer-targets.test.ts
  - packages/domain/unit/fixer-dispute.test.ts
  - packages/domain/unit/triage-answered.test.ts
  - packages/domain/unit/wait.test.ts
  - tickets/1812/design.md
landed: 2026-12-15
domain:
  - UndecidedQuestion
  - answerTargetsOf
  - AnswerQuestions
  - WaitReason (AnswerNotApplied)
  - TriageResult
  - acceptance action (cases agent)
  - casesAnsweredText
  - redoParagraph
  - isAcceptanceSubject
  - Triage prompt
summary: A person's answer that changes the acceptance cases now goes to the
  cases agent alone, not the implementer, which may not edit the cases. Triage's
  undecided-question answers carry an optional `cases` or `implement` target,
  and an answer targeting `cases` runs only the cases agent with a prompt
  quoting the answer; its edits are committed as `…, answered <waitId>`. A
  `stand` or unusable reply, or cases a person wrote, becomes an
  `AnswerNotApplied` wait for the person rather than a fix round, and the shared
  `TriageQuestion` is left untouched.
---

# #1812 bug(acceptance): a person's answer that the cases change goes to the implementer, who may not edit them, instead of the cases agent

- [design.md](design.md)
