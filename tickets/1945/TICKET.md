---
ticket: 1945
title: "pr-fix for PR #1937: CI red in integration (sqlite), integration (postgres)"
kind: lingtai:pr-fix
mode: brief
attempts: 1
spend:
  reported: 1.406047
  estimated: 0
  unpriced: 1
files:
  - packages/project/src/remove.ts
  - packages/verify/integration/static-page.test.ts
  - tickets/1945/design.md
landed: 2026-12-22
domain:
  - static-page integration test
  - verify case open resolution
  - project archive move
  - release board build
  - design note tickets/1945
summary: "The static-page integration test now serves its fixture directory over
  HTTP on 127.0.0.1 instead of a file: base, so `open /index.html` resolves on a
  real origin; `resolveOpen` and its unit test are unchanged. The archive move
  in `packages/project/src/remove.ts` now takes its parent with `dirname`, and
  the design note is recorded under tickets/1945, while the apps/release
  Turbopack-warning fix is not in this diff."
---

# #1945 pr-fix for PR #1937: CI red in integration (sqlite), integration (postgres)

- [design.md](design.md)
