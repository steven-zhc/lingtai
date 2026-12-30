---
ticket: 2002
title: "verify: acceptance's model calls end at an answer that does not fit, and
  each is asked once more"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.908181
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/verify.ts
  - apps/cli/unit/verify-look.test.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/src/seed-loop.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/seed-loop.test.ts
  - tickets/2002/design.md
landed: 2026-12-30
domain:
  - runtimeModel
  - Model.ask
  - ModelAnswer
  - runner call (run.ts)
  - shoot
  - look step
  - taken-when
  - seed params (seed-loop)
  - doInstruction
  - checkValue
  - placeValue
  - translateMissing
  - acceptance (verify-action)
  - tally
  - claude-code adapter (no-structured-answer)
  - ADR 0134 §7
summary: A model answer that does not fit its schema now ends the call at once,
  and the caller asks once more from the start under a new callId. This covers
  acceptance steps, looks, taken-when checks and seed params; the screenshot
  answers are never repaired, and translation keeps the command's own retry.
  runtimeModel sets onMisfit from the question's misfit flag, and the second
  call is made by the caller, never by runtimeModel, so callers that already ask
  twice do not ask four times.
---

# #2002 verify: acceptance's model calls end at an answer that does not fit, and each is asked once more

- [design.md](design.md)
