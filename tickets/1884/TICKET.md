---
ticket: 1884
title: the cases agent checks the case's own rows against each other, and a
  rewrite keeps a step for every claim of a use case
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.933626
  estimated: 0
  unpriced: 2
files:
  - packages/actions/src/acceptance-action.ts
  - packages/verify/src/translation.ts
  - tickets/1884/design.md
landed: 2026-12-20
domain:
  - cases agent
  - CASE_WRITING_RULES
  - use case
  - claim
  - check
  - look
  - given
  - step
  - ticket
  - person's answer
  - cases-change prompt
summary: The cases agent's prompts now say the environment may hold data that no
  `given:` line made, so checks find the case's own rows by seeded values and
  compare them with each other, never by whole-list counts or positions. Both
  cases-change prompts now require that every claim of a use case keep a step,
  with a `look:` replacing a check that cannot be written in code, and the count
  rules are reworded to count only the case's own rows. The decision is that an
  ordering claim between the case's rows stays a plain sentence that the form
  check turns into a `look:`, rather than a position check.
---

# #1884 the cases agent checks the case's own rows against each other, and a rewrite keeps a step for every claim of a use case

- [design.md](design.md)
