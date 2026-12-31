---
ticket: 1998
title: "verify: a check's screenshot shows what it looked at, and its marks are
  written beside it"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 7.687957
  estimated: 0
  unpriced: 8
files:
  - apps/cli/unit/evals-layout.test.ts
  - apps/cli/unit/verify-machine.test.ts
  - apps/cli/unit/verify-run-seed.test.ts
  - packages/verify/integration/picture.test.ts
  - packages/verify/src/align.ts
  - packages/verify/src/allure.ts
  - packages/verify/src/marks.ts
  - packages/verify/src/picture-scripts.ts
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/result.ts
  - packages/verify/src/run.ts
  - packages/verify/unit/allure.test.ts
  - packages/verify/unit/marks.test.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1998/design.md
landed: 2026-12-30
domain:
  - Page
  - Marks
  - StepOutcome
  - Done
  - Rect
  - picture
  - runSteps
  - checkValue
  - placeValue
  - toAllure
  - align
  - spaceOf
  - PlaywrightPage
summary: "Each check that names an element now leaves a screenshot with those
  elements in it, plus a marks JSON (element rectangles, expected, found, and a
  one-sentence result) attached beside it in Allure. The decision: the check
  decides its verdict first and only then the runner calls a new Page.picture
  method, which scrolls for the picture alone and restores the scroll, falling
  back to a plain screenshot if that fails. Steps with no element (do, open,
  look, page-text checks, skipped steps) get no marks file."
---

# #1998 verify: a check's screenshot shows what it looked at, and its marks are written beside it

- [design.md](design.md)
