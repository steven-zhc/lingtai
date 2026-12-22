---
ticket: 1848
title: "implement: the agent can ask Lingtai to run a build command the recipe
  declares, on the host, and gets its result back"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.71111
  estimated: 0
  unpriced: 3
files:
  - packages/agent/src/hook-socket.ts
  - packages/agent/src/index.ts
  - packages/agent/unit/hook-socket-run.test.ts
  - packages/conductor/src/asked-run.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/fix.ts
  - packages/conductor/src/prompt.ts
  - packages/conductor/unit/asked-run.test.ts
  - packages/hook/src/lingtai-hook.ts
  - packages/hook/src/run-plan.ts
  - packages/hook/unit/run-plan.test.ts
  - tickets/1848/design.md
landed: 2026-12-18
domain:
  - implement agent
  - Lingtai conductor
  - hook socket
  - lingtai-hook run mode
  - "declared build command (run: action)"
  - build runner / CommandRunner
  - recipe steps.build
  - run id
  - implement brief
  - fix brief
  - hook server (hook-socket.ts)
  - conduct.ts dispatch and fix round
  - asked-run handler (asked-run.ts)
  - run plan (run-plan.ts)
  - worktree
  - sandbox policy (srt hook-socket directory)
summary: The implement agent can now ask Lingtai to run a command the recipe
  declares at `build:`, by name only. Lingtai runs it on the host in the agent's
  worktree through the build's runner and returns the exit code and kept output
  over the hook socket. The request is forked so it never delays hook verdicts,
  the asking client's bound is the action's timeout plus a grace period, and a
  disconnect stops the command. Undeclared names are refused, and the brief
  lists the askable names with the exact command to ask.
---

# #1848 implement: the agent can ask Lingtai to run a build command the recipe declares, on the host, and gets its result back

- [design.md](design.md)
