---
ticket: 2011
title: "evals: a developer checks any part of layout for free, graded item by
  item through `evals/layout/entry.ts` and `grader.ts`"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 5.590732
  estimated: 0
  unpriced: 2
files:
  - apps/cli/integration/evals-layout.test.ts
  - apps/cli/integration/evals-list.test.ts
  - apps/cli/package.json
  - apps/cli/src/evals/cases.ts
  - apps/cli/src/evals/layout.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/score.ts
  - apps/cli/unit/evals-layout-cases.test.ts
  - apps/cli/unit/evals-layout.test.ts
  - apps/cli/unit/evals-not-in-cli.test.ts
  - apps/cli/unit/evals-score.test.ts
  - evals/define.ts
  - evals/layout/cases/align-1px-apart/case.json
  - evals/layout/cases/align-1px-apart/page.html
  - evals/layout/cases/align-bottom/case.json
  - evals/layout/cases/align-bottom/page.html
  - evals/layout/cases/align-centre/case.json
  - evals/layout/cases/align-centre/page.html
  - evals/layout/cases/align-right/case.json
  - evals/layout/cases/align-right/page.html
  - evals/layout/cases/align-top/case.json
  - evals/layout/cases/align-top/page.html
  - evals/layout/cases/align/align-1px-apart/case.json
  - evals/layout/cases/align/align-1px-apart/page.html
  - evals/layout/cases/align/align-bottom/case.json
  - evals/layout/cases/align/align-bottom/page.html
  - evals/layout/cases/align/align-centre/case.json
  - evals/layout/cases/align/align-centre/page.html
  - evals/layout/cases/align/align-right/case.json
  - evals/layout/cases/align/align-right/page.html
  - evals/layout/cases/align/align-top/case.json
  - evals/layout/cases/align/align-top/page.html
  - evals/layout/cases/align/bar-middle/case.json
  - evals/layout/cases/align/bar-middle/page.html
  - evals/layout/cases/align/headings-near-names/case.json
  - evals/layout/cases/align/headings-near-names/page.html
  - evals/layout/cases/align/hidden-element/case.json
  - evals/layout/cases/align/hidden-element/page.html
  - evals/layout/cases/align/left-aligned/case.json
  - evals/layout/cases/align/left-aligned/page.html
  - evals/layout/cases/align/missing-element/case.json
  - evals/layout/cases/align/missing-element/page.html
  - evals/layout/cases/align/off-centre-2px/case.json
  - evals/layout/cases/align/off-centre-2px/page.html
  - evals/layout/cases/align/off-left-2px/case.json
  - evals/layout/cases/align/off-left-2px/page.html
  - evals/layout/cases/align/off-top-2px/case.json
  - evals/layout/cases/align/off-top-2px/page.html
  - evals/layout/cases/align/padding-hides/case.json
  - evals/layout/cases/align/padding-hides/page.html
  - evals/layout/cases/align/table-buttons-one-name/case.json
  - evals/layout/cases/align/table-buttons-one-name/page.html
  - evals/layout/cases/align/task-head-padding-in-line/case.json
  - evals/layout/cases/align/task-head-padding-in-line/page.html
  - evals/layout/cases/bar-middle/case.json
  - evals/layout/cases/bar-middle/page.html
  - evals/layout/cases/footer-space-unequal/case.json
  - evals/layout/cases/footer-space-unequal/page.html
  - evals/layout/cases/headings-near-names/case.json
  - evals/layout/cases/headings-near-names/page.html
  - evals/layout/cases/hidden-element/case.json
  - evals/layout/cases/hidden-element/page.html
  - evals/layout/cases/left-aligned/case.json
  - evals/layout/cases/left-aligned/page.html
  - evals/layout/cases/missing-element/case.json
  - evals/layout/cases/missing-element/page.html
  - evals/layout/cases/off-centre-2px/case.json
  - evals/layout/cases/off-centre-2px/page.html
  - evals/layout/cases/off-left-2px/case.json
  - evals/layout/cases/off-left-2px/page.html
  - evals/layout/cases/off-top-2px/case.json
  - evals/layout/cases/off-top-2px/page.html
  - evals/layout/cases/padding-hides/case.json
  - evals/layout/cases/padding-hides/page.html
  - evals/layout/cases/space-equal-in-container/case.json
  - evals/layout/cases/space-equal-in-container/page.html
  - evals/layout/cases/space-equal-in-window/case.json
  - evals/layout/cases/space-equal-in-window/page.html
  - evals/layout/cases/space-in-window/case.json
  - evals/layout/cases/space-in-window/page.html
  - evals/layout/cases/space/footer-space-unequal/case.json
  - evals/layout/cases/space/footer-space-unequal/page.html
  - evals/layout/cases/space/space-equal-in-container/case.json
  - evals/layout/cases/space/space-equal-in-container/page.html
  - evals/layout/cases/space/space-equal-in-window/case.json
  - evals/layout/cases/space/space-equal-in-window/page.html
  - evals/layout/cases/space/space-in-window/case.json
  - evals/layout/cases/space/space-in-window/page.html
  - evals/layout/cases/table-buttons-one-name/case.json
  - evals/layout/cases/table-buttons-one-name/page.html
  - evals/layout/cases/task-head-padding-in-line/case.json
  - evals/layout/cases/task-head-padding-in-line/page.html
  - evals/layout/entry.ts
  - evals/layout/grader.ts
  - evals/layout/unit/entry.test.ts
  - evals/layout/unit/grader.test.ts
  - evals/layout/unit/prompt.test.ts
  - evals/package.json
  - evals/tsconfig.json
  - package.json
  - packages/actions/unit/tamper-watch.test.ts
  - pnpm-lock.yaml
  - pnpm-workspace.yaml
  - tickets/2011/design.md
  - vitest.config.ts
landed: 2027-01-01
domain:
  - Eval
  - Grader
  - Fault
  - Item
  - Case
  - Scenario
  - Prompt
  - Runner
  - Layout eval
  - Verdict
summary: The `layout` eval moved out of the runner
  (`apps/cli/src/evals/layout.ts`) into a new `evals/` workspace package, where
  each eval is a folder with an `entry.ts` and a `grader.ts` and its 20 cases
  sit under `align/` and `space/`. `pnpm evals --dry` now checks any eval,
  scenario or case for free, grading each item with a reason and classing
  failures as page, measurement or case faults; the graded answer is the first
  ask, and a second ask after a right `null` is reported as recovered but not
  graded.
---

# #2011 evals: a developer checks any part of layout for free, graded item by item through `evals/layout/entry.ts` and `grader.ts`

- [design.md](design.md)
