---
ticket: 1965
title: An outcome block in the wrong shape is reported as what was wrong with
  it, not as no outcome
kind: bug
mode: brief
attempts: 1
spend:
  reported: 4.166412
  estimated: 0
  unpriced: 3
files:
  - doc/reference.md
  - packages/actions/src/action.ts
  - packages/actions/unit/agent-action.test.ts
  - packages/actions/unit/with-redo-paragraph.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/run-attempt.ts
  - packages/domain/src/attempt.ts
  - packages/domain/src/events.ts
  - packages/domain/src/implement-outcome.ts
  - packages/domain/unit/implement-outcome.test.ts
  - packages/domain/unit/ticket-release-cause.test.ts
  - tickets/1965/design.md
landed: 2026-12-26
domain:
  - outcome block
  - implement outcome parser (blockOf, parseImplementOutcome,
    decideImplementOutcome)
  - Block schema (unchanged)
  - AgentFailed
  - RedoNote
  - redo paragraph (redoParagraph, REDO_PARAGRAPH)
  - StepRedone event
  - pendingRedoOf
  - wallOf account-limit guard
summary: An outcome block that claims to be an outcome but fails the schema now
  ends the step as AgentFailed with a `why` naming the specific fault (unknown
  key, missing `findings`, bad `index`, or invalid JSON), built from zod's
  issues rather than the agent's prose, instead of "the final message declared
  no outcome". A redo of that step carries the refusal in its brief and drops
  the `Implemented` example, while a message with no outcome block keeps today's
  sentence and redo.
---

# #1965 An outcome block in the wrong shape is reported as what was wrong with it, not as no outcome

- [design.md](design.md)
