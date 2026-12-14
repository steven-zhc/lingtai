---
ticket: 1768
title: "bug(pr): an open PR that conflicts with main goes back to sync instead
  of waiting on CI that never starts"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 4.460884
  estimated: 0
  unpriced: 3
files:
  - apps/board/src/lib/history.ts
  - apps/board/unit/history.test.ts
  - doc/events.json
  - doc/reference.md
  - packages/conductor/src/pr-conflict.ts
  - packages/conductor/src/pr-git.ts
  - packages/conductor/src/pr.ts
  - packages/conductor/unit/pr-ci.test.ts
  - packages/conductor/unit/pr-sweep.test.ts
  - packages/daemon/src/work-loop.ts
  - packages/domain/scripts/events.ts
  - packages/domain/src/events.ts
  - packages/domain/src/pr.ts
  - packages/domain/unit/pr-main-conflicted.test.ts
  - packages/project/src/pr.ts
  - tickets/1768/design.md
landed: 2026-12-14
domain:
  - PR
  - PrMainConflicted event
  - "PrInProgress event (because: main-conflict)"
  - PrWaiting (sync-conflict, ci-none-started, ci-timeout)
  - pr-conflict check (mainConflict)
  - ciStep
  - learnOnePr sweep
  - sync step (pr-sync)
  - conflict agent
  - PR step 8 (ci)
  - ADR 0131 §3 and §8
summary: "An open PR that conflicts with `main` now goes back to step 2 (sync)
  and the conflict agent takes it, instead of waiting on CI that never starts.
  Lingtai detects the conflict itself with local git (`isAncestor`, then
  `merge-tree --write-tree`) in `ciStep` and in the sweep of *In review* PRs,
  and records one `PrMainConflicted` event per `main` commit that reuses the
  `PrInProgress` rework path (`because: 'main-conflict'`). Behind-but-clean PRs,
  failed reads and already-spent rounds on the same `main` commit trigger
  nothing."
---

# #1768 bug(pr): an open PR that conflicts with main goes back to sync instead of waiting on CI that never starts

- [design.md](design.md)
