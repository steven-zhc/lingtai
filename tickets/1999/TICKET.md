---
ticket: 1999
title: "feat(board): a step's screenshot is marked where the step looked, with
  the result as a sentence above it"
kind: feature
mode: spec
attempts: 1
spend:
  reported: 3.353306
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/app/globals.css
  - apps/board/src/app/marks-layer.tsx
  - apps/board/src/app/use-case-row.tsx
  - apps/board/src/lib/acceptance-read.ts
  - apps/board/src/lib/acceptance-view.ts
  - apps/board/unit/fixture-uc4/seed-uc4-result.json
  - apps/board/unit/fixture-uc4/uc4-align-marks-attachment.json
  - apps/board/unit/fixture-uc4/uc4-before-marks-attachment.json
  - apps/board/unit/fixture-uc4/uc4-do-marks-attachment.json
  - apps/board/unit/fixture-uc4/uc4-missing-marks-attachment.json
  - apps/board/unit/fixture-uc4/uc4-pass-marks-attachment.json
  - apps/board/unit/fixture-uc4/uc4-value-marks-attachment.json
  - apps/board/unit/marks.test.tsx
  - apps/board/unit/uc4-marks.ts
  - apps/board/unit/use-cases.test.ts
  - tickets/1999/design.md
landed: 2026-12-30
domain:
  - Step screenshot
  - Marks file
  - StepMarks
  - Step
  - Use case
  - Lightbox
  - Acceptance step
  - Step row
  - Attempt seed
summary: "A failed or passed step's screenshot, opened in the board's lightbox,
  now carries its marks from the step's marks file: red or green boxes, dashed
  edge lines, and labels printed as the file wrote them, with a passed/failed
  sentence above the picture and a Hide/Show marks toggle. The decisions: the
  board keeps its own StepMarks type and parser rather than importing
  @lingtai/verify, a marks file with any out-of-bounds box is dropped whole
  (sentence included), labels are HTML over an SVG so they stay readable at any
  size, and the attempt seed gains a fourth \"Marks\" use case."
---

# #1999 feat(board): a step's screenshot is marked where the step looked, with the result as a sentence above it

- [design.md](design.md)
