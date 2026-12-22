---
ticket: 1828
title: "acceptance: a seed the ticket's design names is the implementer's to
  change; any other change under verify.seeds stays refused"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.592939
  estimated: 0
  unpriced: 3
files:
  - packages/actions/src/agent-action.ts
  - packages/actions/src/from-recipe.ts
  - packages/actions/unit/designed-seeds-prompts.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/designed-seeds.ts
  - packages/conductor/unit/designed-seeds.test.ts
  - packages/domain/src/events.ts
  - packages/domain/src/implement-outcome.ts
  - packages/domain/unit/implement-outcome-cases.test.ts
  - tickets/1828/design.md
landed: 2026-12-16
domain:
  - verify.seeds
  - design note
  - design step
  - StepEnded event
  - attempt stream
  - casesCheckOf
  - SeedTouched
  - acceptance cases
  - cases file
  - cases.steps.json
  - review prompt
  - design prompt
summary: A seed the ticket's design names is now the implementer's to change,
  while any other change under `verify.seeds` is still refused. The design
  note's `seeds:` frontmatter is read from the committed `design` StepEnded on
  the attempt's stream, never from the worktree, and `casesCheckOf` passes
  changes inside those seed directories; the review prompt names the list and
  treats an uncalled-for seed change as blocking.
---

# #1828 acceptance: a seed the ticket's design names is the implementer's to change; any other change under verify.seeds stays refused

- [design.md](design.md)
