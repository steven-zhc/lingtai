---
ticket: 1997
title: "evals: the layout eval has twenty cases, six of them held out"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 4.969152
  estimated: 0
  unpriced: 4
files:
  - apps/cli/integration/evals-layout.test.ts
  - apps/cli/unit/evals-layout-cases.test.ts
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
  - evals/layout/cases/bar-middle/case.json
  - evals/layout/cases/bar-middle/page.html
  - evals/layout/cases/footer-space-unequal/case.json
  - evals/layout/cases/footer-space-unequal/page.html
  - evals/layout/cases/headings-near-names/case.json
  - evals/layout/cases/headings-near-names/page.html
  - evals/layout/cases/hidden-element/case.json
  - evals/layout/cases/hidden-element/page.html
  - evals/layout/cases/off-centre-2px/case.json
  - evals/layout/cases/off-centre-2px/page.html
  - evals/layout/cases/off-left-2px/case.json
  - evals/layout/cases/off-left-2px/page.html
  - evals/layout/cases/off-top-2px/case.json
  - evals/layout/cases/off-top-2px/page.html
  - evals/layout/cases/space-equal-in-container/case.json
  - evals/layout/cases/space-equal-in-container/page.html
  - evals/layout/cases/space-equal-in-window/case.json
  - evals/layout/cases/space-equal-in-window/page.html
  - evals/layout/cases/table-buttons-one-name/case.json
  - evals/layout/cases/table-buttons-one-name/page.html
  - evals/layout/cases/task-head-padding-in-line/case.json
  - evals/layout/cases/task-head-padding-in-line/page.html
  - tickets/1997/design.md
landed: 2026-12-30
domain:
  - layout eval case
  - held-out case
  - case.json
  - page.html
  - bar
  - ticket table
  - task page head
  - footer
  - layout eval integration test
  - layout eval case unit test
summary: The layout eval grew from four cases to twenty, with six held out and
  at least four built from the board's own markup with made-up content. The
  decision was to add sixteen folders of case.json and page.html with fixed px
  sizes and positions so no label depends on font metrics, and to change no
  runner code, grade, or placePrompt.
---

# #1997 evals: the layout eval has twenty cases, six of them held out

- [design.md](design.md)
