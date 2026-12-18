---
ticket: 1838
title: a seed command's claim is held by the kernel, so a killed holder never
  blocks the next one
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.30656
  estimated: 0
  unpriced: 2
files:
  - apps/cli/integration/seed-claim.test.ts
  - apps/cli/src/prompt.ts
  - apps/cli/src/seed-branch-live.ts
  - apps/cli/src/seed-branch.ts
  - apps/cli/src/seed-claim.ts
  - apps/cli/src/verify-init.ts
  - apps/cli/unit/seed-branch.test.ts
  - apps/cli/unit/seed-run.test.ts
  - apps/cli/unit/verify-init.test.ts
  - apps/cli/unit/verify-run.test.ts
  - tickets/1838/design.md
landed: 2026-12-18
domain:
  - SeedSession
  - seed claim
  - ClaimAnswer
  - seed worktree
  - verify init
  - verify init confirm prompt
  - file lock (kernel-held lock)
  - seed command
  - reclaimPending sweep
summary: The seed claim (SeedSession.claim) moved off O_EXCL-plus-pid files onto
  @lingtai/env's kernel file lock, keyed seed:<project>:<id> in a new
  seed-claim.ts, so a killed holder no longer blocks the next seed command.
  Refusals now name the holder (or say it is unknown), and SIGTERM/SIGHUP at
  either verify init confirm now abort the prompt, exit 130 and release the
  claim. The old takeClaim, isAbandoned, isAlive and the pid-based reclaim were
  deleted rather than patched.
---

# #1838 a seed command's claim is held by the kernel, so a killed holder never blocks the next one

- [design.md](design.md)
