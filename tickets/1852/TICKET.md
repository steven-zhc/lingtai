---
ticket: 1852
title: "board: the ticket page spans the window with no canvas grid, and each
  block has one frame and one rule"
kind: feature
mode: spec
attempts: 2
spend:
  reported: 13.993652
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/app/bar.tsx
  - apps/board/src/app/globals.css
  - apps/board/src/app/p/[project]/ticket/[n]/layout.tsx
  - apps/board/unit/task-page.test.tsx
  - tickets/1852/cases.md
  - tickets/1852/cases.steps.json
  - tickets/1852/design.md
landed: 2026-12-18
domain:
  - ticket page
  - task page layout
  - standing column
  - ticket panel
  - where-it-is panel
  - attempt panel
  - decision cards
  - board stylesheet
summary: "The ticket page now spans the window within the 16px gutter, with no
  canvas grid and no 75rem or 82rem cap, in every state. It takes its own
  task-page class instead of changing the shared `.detail-body`, and the
  per-state width and grid rules are deleted. Each block gets one frame and one
  rule: the doubled rules under the title, in the ticket panel, in Where it is,
  in the attempt and on the standing column are removed, and the running page's
  live pulse goes with the column's left stripe."
---

# #1852 board: the ticket page spans the window with no canvas grid, and each block has one frame and one rule

- [design.md](design.md)
- [cases.md](cases.md)
