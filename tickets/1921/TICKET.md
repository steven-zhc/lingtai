---
ticket: 1921
title: "hook: `lingtai-hook run <name>` always ends with an `exited <code>` line
  or a reason, and never prints nothing"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.441935
  estimated: 0
  unpriced: 1
files:
  - packages/agent/src/hook-socket.ts
  - packages/agent/src/index.ts
  - packages/agent/unit/hook-socket-run.test.ts
  - packages/conductor/src/conduct.ts
  - packages/hook/src/lingtai-hook.ts
  - packages/hook/src/run-plan.ts
  - packages/hook/unit/run-plan.test.ts
  - tickets/1921/design.md
landed: 2026-12-20
domain:
  - lingtai-hook client (run mode and deny path,
    packages/hook/src/lingtai-hook.ts)
  - run-plan (finish, refusal, answered, exitLine in
    packages/hook/src/run-plan.ts)
  - hook-socket runDeclared (packages/agent/src/hook-socket.ts)
  - onRun run-log entry (packages/conductor/src/conduct.ts)
summary: "`lingtai-hook run <name>` now always ends with either the command
  output plus a `lingtai-hook: <name> exited <code>` line, or a single
  `lingtai-hook: …` reason, and it no longer exits before that text is flushed.
  The decision: `run-plan.ts` gets a `finish(stream, text, code, exit)` that
  calls exit only from the write callback (including the error case), and every
  path in the client returns an ending for `finish` instead of calling
  `process.exit` directly. The run log also records the server's refusal
  reason."
---

# #1921 hook: `lingtai-hook run <name>` always ends with an `exited <code>` line or a reason, and never prints nothing

- [design.md](design.md)
