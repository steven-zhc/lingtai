---
ticket: 2001
title: "verify: a layout check on a page whose stylesheet did not load from
  another server is not tested, instead of red"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 3.480749
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/app/globals.css
  - apps/board/src/app/use-case-row.tsx
  - apps/board/src/lib/acceptance-read.ts
  - apps/board/src/lib/acceptance-view.ts
  - apps/board/unit/marks.test.tsx
  - apps/board/unit/not-tested.test.ts
  - apps/cli/src/verify-machine.ts
  - apps/cli/unit/evals-layout.test.ts
  - packages/actions/src/verify-action.ts
  - packages/actions/unit/verify-action-not-tested.test.ts
  - packages/verify/src/allure.ts
  - packages/verify/src/result.ts
  - packages/verify/src/run.ts
  - packages/verify/unit/run.test.ts
  - tickets/2001/design.md
landed: 2026-12-30
domain:
  - Page
  - layout check
  - placeValue
  - StepOutcome
  - VerifyStepRead
  - verify action rerun
  - acceptance board row
  - passed evidence
  - Allure parameter 'not tested'
summary: "A layout check (`check: align`, `check: same space`) on a page whose
  stylesheet failed to load from another server now ends as skipped with
  \"cannot be tested: the stylesheet <address> did not load\", with no model
  call and its screenshot kept, instead of red. The application's own stylesheet
  still runs the check, and a red stays red. A red first run followed by an
  untested rerun keeps its red without a flaky check, and the board and passed
  evidence show the step as not tested."
---

# #2001 verify: a layout check on a page whose stylesheet did not load from another server is not tested, instead of red

- [design.md](design.md)
