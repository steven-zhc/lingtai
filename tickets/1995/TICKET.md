---
ticket: 1995
title: "evals: the layout eval grades its cases, and a dry run proves the labels
  without a model"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.280297
  estimated: 0
  unpriced: 3
files:
  - apps/cli/integration/evals-layout.test.ts
  - apps/cli/src/evals/layout.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/unit/evals-layout.test.ts
  - apps/cli/unit/evals-not-in-cli.test.ts
  - evals/layout/cases/left-aligned/case.json
  - evals/layout/cases/left-aligned/page.html
  - evals/layout/cases/missing-element/case.json
  - evals/layout/cases/missing-element/page.html
  - evals/layout/cases/padding-hides/case.json
  - evals/layout/cases/padding-hides/page.html
  - evals/layout/cases/space-in-window/case.json
  - evals/layout/cases/space-in-window/page.html
  - package.json
  - packages/domain/unit/effect-ratchet.test.ts
  - packages/verify/src/index.ts
  - packages/verify/src/run.ts
  - tickets/1995/design.md
landed: 2026-12-30
domain:
  - layout eval
  - eval runner (apps/cli/src/evals/run.ts)
  - eval case (case.json and page.html)
  - case label (a, b, absent)
  - run grade
  - dry run model
  - snapshot line and ref resolution (verify run.ts)
  - HOST_EDGES ratchet row
  - root pnpm evals script
summary: "Added `pnpm evals layout --dry`, which runs four layout cases through
  the production runner in a real browser with a model that answers from each
  case's labels, and grades every run (right, miss, wrong element, false alarm,
  not found, no answer). Decisions: the grade reads the first recorded model
  answer against labels resolved from the snapshot, label checks stop the run
  before any model call, and the runner's single `Effect.run*` is a host edge
  approved as one new `HOST_EDGES` row with no baseline numbers raised."
---

# #1995 evals: the layout eval grades its cases, and a dry run proves the labels without a model

- [design.md](design.md)
