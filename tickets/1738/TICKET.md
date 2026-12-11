---
ticket: 1738
title: "tech-debt(board): the release's board holds only what runs — no
  Turbopack warnings, no tests or source in it"
kind: tech-debt
mode: brief
attempts: 2
spend:
  reported: 1.802545
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/lib/acceptance-read.ts
  - apps/board/src/lib/verify-files.ts
  - apps/release/integration/build.test.ts
  - apps/release/src/board-output.ts
  - apps/release/src/build.ts
  - apps/release/unit/board-output.test.ts
  - packages/agent/src/claude-run-dir.ts
  - packages/agent/src/codex.ts
  - packages/conductor/src/create-app.ts
  - packages/env/src/lock.ts
  - tickets/1738/design.md
landed: 2026-12-11
domain:
  - apps/board (standalone output, lib/acceptance-read.ts, lib/verify-files.ts)
  - apps/release (buildBoard, board-output.ts, standalone board/ layout)
  - packages/agent (claude-run-dir.ts, codex.ts)
  - packages/conductor (create-app.ts)
  - packages/env (lock.ts)
  - Turbopack build warning gate
  - Release board output pruning (node_modules kept)
summary: "Made the release's board output hold only what runs: the 14 Turbopack
  warnings are silenced with /*turbopackIgnore: true*/ opt-outs at each flagged
  call site (in apps/board and packages agent, conductor, env), buildBoard now
  fails the release if next build prints a Turbopack warning, and after the copy
  it prunes apps/board/{src,unit,integration,test} and every .DS_Store under
  board/, throwing if any remain. The stray-path and warning-detection decisions
  live as pure functions in a new apps/release/src/board-output.ts, unit-tested
  in apps/release/unit/board-output.test.ts, with the design note's placement
  rules followed (comments on the flagged call's first argument, prune by exact
  path, not by name)."
---

# #1738 tech-debt(board): the release's board holds only what runs — no Turbopack warnings, no tests or source in it

- [design.md](design.md)
