---
ticket: 2012
title: "evals: layout's held-out cases ask what no ordinary case asks, and
  `--dry` refuses one that repeats"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.356397
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/evals/run.ts
  - apps/cli/unit/evals-layout-cases.test.ts
  - apps/cli/unit/evals-layout.test.ts
  - evals/layout/cases/align/align-1px-apart/case.json
  - evals/layout/cases/align/align-1px-apart/page.html
  - evals/layout/cases/align/align-bottom/case.json
  - evals/layout/cases/align/align-bottom/page.html
  - evals/layout/cases/align/missing-button/case.json
  - evals/layout/cases/align/missing-button/page.html
  - evals/layout/cases/align/near-name-buttons/case.json
  - evals/layout/cases/align/near-name-buttons/page.html
  - evals/layout/cases/align/off-centre-2px/case.json
  - evals/layout/cases/align/off-centre-2px/page.html
  - evals/layout/cases/align/search-box-by-what-it-is/case.json
  - evals/layout/cases/align/search-box-by-what-it-is/page.html
  - tickets/2012/design.md
landed: 2027-01-01
domain:
  - layout eval
  - held-out case
  - ordinary case
  - dry run (pnpm evals --dry)
  - placePrompt prompt
  - case.json
  - page.html
  - snapshot
  - step description
  - ADR 0133
summary: Three of layout's six held-out cases sent the same prompt as ordinary
  cases, so they tested nothing new. They are replaced with near-name-buttons,
  search-box-by-what-it-is and missing-button, each asking a distinct question.
  Per ADR 0133 §5, `pnpm evals --dry` now counts distinct questions and refuses
  any held-out case whose question repeats an ordinary one.
---

# #2012 evals: layout's held-out cases ask what no ordinary case asks, and `--dry` refuses one that repeats

- [design.md](design.md)
