---
ticket: 1752
title: "feature(acceptance): the cases agent runs at implement beside the
  implementer, never sees its code, and acceptance: at design is refused"
kind: feature
mode: brief
attempts: 2
spend:
  reported: 13.116176
  estimated: 0
  unpriced: 4
files:
  - doc/events.json
  - doc/plugins/acceptance.md
  - doc/plugins/index.md
  - packages/actions/src/acceptance-action.ts
  - packages/actions/src/action.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/actions/unit/pipeline-implement-beside.test.ts
  - packages/conductor/src/attempt-writer.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/keep-port.ts
  - packages/conductor/src/record-prompt.ts
  - packages/conductor/src/run-attempt.ts
  - packages/conductor/src/step-outcome.ts
  - packages/conductor/unit/attempt-writer.test.ts
  - packages/conductor/unit/conduct-the-cases-agent-runs-beside-the-implementer.test.ts
  - packages/conductor/unit/keep-port.test.ts
  - packages/conductor/unit/step-matrix.test.ts
  - packages/conductor/unit/step-outcome-set-aside.test.ts
  - packages/domain/src/action.ts
  - packages/domain/src/attempt-next.ts
  - packages/domain/src/attempt.ts
  - packages/domain/src/events.ts
  - packages/domain/unit/attempt.test.ts
  - packages/domain/unit/declined-reason.test.ts
  - packages/recipe/src/recipe.ts
  - packages/recipe/unit/implement-only-agent.test.ts
  - tickets/1752/design.md
landed: 2026-12-13
domain:
  - acceptance plugin (acceptancePlugin)
  - acceptance action (acceptance-action)
  - implement step
  - design step
  - cases agent
  - implementer (work action)
  - attempt stream / event store writer
  - hook server
  - step outcome / StepEnded
  - acceptance cases commit
  - conducting recipe (Studio recipe.yml)
  - ADR 0132 §7
summary: "Moved the acceptance (cases) plugin from the design step to implement,
  so the cases agent now runs beside the implementer: it sees the ticket, design
  note, example and seed frontmatter but never the code, and the implementer is
  not shown the cases. Lingtai commits the cases alone after both finish and the
  check passes; declaring acceptance: at design is refused by name, pointing to
  implement:. Both actions append to the attempt's stream through one serialised
  writer, to avoid the #1722 race. The conducting recipe on the Studio machine
  still needs editing after the daemon restarts."
---

# #1752 feature(acceptance): the cases agent runs at implement beside the implementer, never sees its code, and acceptance: at design is refused

- [design.md](design.md)
