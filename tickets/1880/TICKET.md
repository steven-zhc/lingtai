---
ticket: 1880
title: "cases: the cases prompt, the generic example and the form check carry
  0132 §2's rules for writing a check"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.92269
  estimated: 0
  unpriced: 4
files:
  - apps/cli/assets/e2e/example.md
  - apps/cli/unit/example-template.test.ts
  - e2e/example.md
  - packages/actions/src/acceptance-action.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/verify/src/index.ts
  - packages/verify/src/translation.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1880/design.md
landed: 2026-12-19
domain:
  - cases prompt
  - CASE_WRITING_RULES
  - form check (translationPrompt)
  - RULES
  - unanchoredNegatives
  - checkCases
  - acceptanceText
  - casesReviewText
  - casesAnsweredText
  - generic example (EXAMPLE_TEMPLATE)
  - verify.example
  - use case
  - check step
  - refusal
  - ADR 0132
summary: The cases agent's prompt, Lingtai's generic example and this repo's own
  verify.example now carry ADR 0132 §2's rules for writing a check, stated once
  as CASE_WRITING_RULES in @lingtai/verify. The form check refuses a vague
  subject and a two-thing check, each with what to write instead, and a
  code-level anchor check refuses a negative that has no positive sentence
  before it on the same page. The two-thing split is kept, since ADR 0132 §7
  requires it, and count = 0 stays allowed.
---

# #1880 cases: the cases prompt, the generic example and the form check carry 0132 §2's rules for writing a check

- [design.md](design.md)
