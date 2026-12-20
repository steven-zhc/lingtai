---
ticket: 1888
title: the seed shell sets NODE_USE_ENV_PROXY=1, so a Node seed's fetch goes
  through srt's proxy
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.702701
  estimated: 0
  unpriced: 1
files:
  - packages/sandbox/src/seed-shell.ts
  - packages/sandbox/unit/seed-shell.test.ts
  - tickets/1888/design.md
landed: 2026-12-20
domain:
  - seed shell
  - SEED_SHELL_PREFIX
  - seed
  - srt proxy
  - seedShellScript
  - acceptance
summary: The seed shell prefix now exports NODE_USE_ENV_PROXY=1 next to the
  existing no_proxy clearing, so a Node seed's fetch goes through srt's proxy
  and reaches the application without a per-command flag. The change goes in the
  shared prefix rather than in each seed's command line, and the existing test's
  start-of-script check is kept, with a new assertion for the variable added
  beside it.
---

# #1888 the seed shell sets NODE_USE_ENV_PROXY=1, so a Node seed's fetch goes through srt's proxy

- [design.md](design.md)
