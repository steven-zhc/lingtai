---
ticket: 1881
title: verify init writes its example seed however the proof ended, with a note
  when it is not proven
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.174875
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/verify-init.ts
  - apps/cli/src/verify-seed.ts
  - apps/cli/unit/verify-init.test.ts
  - apps/cli/unit/verify-seed.test.ts
  - tickets/1881/design.md
landed: 2026-12-20
domain:
  - verify init
  - example seed
  - seed proof
  - seed note
  - seed write
  - verify-init.ts
  - verify-seed.ts
summary: "`verify init` now writes its example seed on every outcome except
  Ctrl+C: a proven seed carries no note, and an unproven one carries a note
  naming the step that answered wrong or saying it could not be proven, per 0132
  §12. The proof is stopped like any other run, and the `wrongBefore` special
  case, the proof-only let-finish in `onLogLost` and environment exit, and the
  block that returned exit 1 for a stopped proof with a wrong step are removed."
---

# #1881 verify init writes its example seed however the proof ended, with a note when it is not proven

- [design.md](design.md)
