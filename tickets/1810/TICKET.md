---
ticket: 1810
title: "feat(board): the step rail draws nine segments and shows the router's
  decision under the step the attempt left"
kind: feature
mode: brief
attempts: 2
spend:
  reported: 8.699558
  estimated: 0
  unpriced: 6
files:
  - apps/board/src/app/attempt-tab.tsx
  - apps/board/src/app/globals.css
  - apps/board/src/app/page.tsx
  - apps/board/src/app/rail.tsx
  - apps/board/src/lib/progress.ts
  - apps/board/src/lib/task.ts
  - apps/board/unit/progress.test.ts
  - apps/board/unit/rail.test.tsx
  - apps/board/unit/task-page.test.tsx
  - apps/board/unit/what-an-attempt-shows-today.test.tsx
  - tickets/1810/design.md
landed: 2026-12-14
domain:
  - AttemptState
  - AttemptProgress
  - StoredRoute
  - Step
  - STEPS
summary: The task page's step rail now draws nine segments instead of ten, with
  no `proposed` segment on any board rail. The attempt's latest routing decision
  is drawn as one line under the step it left (`↩ <step>`, `→ go on`, `● waiting
  on you`, `↺ new attempt`). The decision was to filter `proposed` out only
  where the board draws the rail and to derive the routing line in
  `progress.ts`, leaving `Step`/`STEPS` and `progressOf`'s ten steps unchanged
  for the other readers.
---

# #1810 feat(board): the step rail draws nine segments and shows the router's decision under the step the attempt left

- [design.md](design.md)
