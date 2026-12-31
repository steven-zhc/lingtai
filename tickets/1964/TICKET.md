---
ticket: 1964
title: The board's typecheck reads route types regenerated from the source,
  never a stale .next/types left in a worktree
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.124395
  estimated: 0
  unpriced: 0
files:
  - apps/board/package.json
  - tickets/1964/design.md
landed: 2026-12-26
domain:
  - apps/board typecheck script
  - generated route types (.next/types)
  - next-env.d.ts
  - apps/board tsconfig include
summary: "The board's `typecheck` script now runs `next typegen && tsc
  --noEmit`, so route types are regenerated from the source before `tsc` and a
  stale `apps/board/.next/types` left in a worktree can no longer turn typecheck
  red. The `&&` is deliberate: a failing `next typegen` stays red with Next's
  own message, and `tsconfig.json` and the other packages are left unchanged."
---

# #1964 The board's typecheck reads route types regenerated from the source, never a stale .next/types left in a worktree

- [design.md](design.md)
