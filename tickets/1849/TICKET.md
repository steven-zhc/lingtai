---
ticket: 1849
title: "board: the task page names the commit each acceptance result ran on and
  the commit each fix round left"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.292867
  estimated: 0
  unpriced: 3
files:
  - apps/board/src/app/acceptance-block.tsx
  - apps/board/src/app/attempt-tab.tsx
  - apps/board/src/app/evidence.tsx
  - apps/board/src/lib/acceptance-read.ts
  - apps/board/src/lib/acceptance-view.ts
  - apps/board/src/lib/fix-rounds.ts
  - apps/board/src/lib/task.ts
  - apps/board/unit/acceptance-block.test.tsx
  - apps/board/unit/fix-rounds.test.tsx
  - packages/domain/src/acceptance-spend.ts
  - tickets/1849/design.md
landed: 2026-12-18
domain:
  - AcceptanceView
  - acceptance-block
  - StepEvidence
  - acceptance-read
  - fix-rounds
  - verify action onSha
  - fix round row
  - implement row
  - attempt page
summary: The task page now names the short sha each acceptance result ran on, on
  the build row's acceptance facts line and in the "earlier commit" notes, and
  each fix round's row names the commit it left or says it committed nothing.
  The sha comes from the results directory's commit file, falling back to the
  verify action's onSha, so no new event or field was added.
---

# #1849 board: the task page names the commit each acceptance result ran on and the commit each fix round left

- [design.md](design.md)
