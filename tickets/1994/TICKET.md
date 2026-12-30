---
ticket: 1994
title: "agent: Claude Code can end a call at the first answer that does not fit
  its schema"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.031801
  estimated: 0
  unpriced: 2
files:
  - packages/agent/src/claude-code.ts
  - packages/agent/src/runtime.ts
  - packages/agent/src/schema-fit.ts
  - packages/agent/unit/misfit.test.ts
  - tickets/1994/design.md
landed: 2026-12-30
domain:
  - RunRequest
  - RunOutcome
  - Claude Code adapter
  - StructuredOutput tool call
  - schema-fit
  - no-structured-answer failure
  - ACT_SCHEMA
summary: "Added an opt-in `RunRequest.onMisfit` ('end' | 'repair') so the Claude
  Code adapter ends a call at the first StructuredOutput answer that does not
  fit its schema, instead of letting the command retry and overspend the budget.
  With 'repair', an answer wrong only by spaces around key names is trimmed,
  checked against a small pure schema subset in `schema-fit.ts`, and used;
  otherwise the outcome is `no-structured-answer` with `costUsd` null. Nothing
  sets the flag in this change, so existing calls are unaffected until #2002."
---

# #1994 agent: Claude Code can end a call at the first answer that does not fit its schema

- [design.md](design.md)
