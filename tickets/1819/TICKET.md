---
ticket: 1819
title: "sandbox: an agent may start and reach its own local services, and never
  a service that was listening before it"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.311134
  estimated: 0
  unpriced: 2
files:
  - packages/conductor/src/sandbox-record.ts
  - packages/conductor/unit/sandbox-record.test.ts
  - packages/domain/src/events.ts
  - packages/recipe/src/recipe.ts
  - packages/sandbox/src/live.ts
  - packages/sandbox/src/port.ts
  - packages/sandbox/src/sandbox.ts
  - packages/sandbox/unit/sandbox.test.ts
  - patches/@anthropic-ai__sandbox-runtime@0.0.83.patch
  - pnpm-lock.yaml
  - pnpm-workspace.yaml
  - tickets/1819/design.md
landed: 2026-12-16
domain:
  - sandbox
  - srt patch (@anthropic-ai/sandbox-runtime 0.0.83)
  - generateSandboxProfile
  - SandboxFsPort
  - Sandbox.wrap / Wrapped.loopback
  - policy (instanceConfig / SRT_VERSION)
  - SandboxBoundaryRecorded (sandboxed boundary)
  - recipe (verify sandbox comment)
  - seed shell
summary: "On macOS, each wrapped sandbox command now gets loopback: it can bind
  and connect to its own local services, but not to any TCP port already
  listening when that command starts. The change patches srt 0.0.83 to add a
  per-command deny list, which Lingtai fills from `lsof` on each wrap, leaving
  out srt's proxy ports and failing closed to today's profile if the read fails.
  There is no recipe option, Linux is unchanged, and the on-Studio check remains
  with the operator."
---

# #1819 sandbox: an agent may start and reach its own local services, and never a service that was listening before it

- [design.md](design.md)
