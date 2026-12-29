---
ticket: 1962
title: Each use case shows one red or green square per acceptance round
kind: feature
mode: spec
attempts: 2
spend:
  reported: 9.804927
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/app/globals.css
  - apps/board/src/app/use-cases-view.tsx
  - apps/board/src/lib/acceptance-read.ts
  - apps/board/src/lib/acceptance-view.ts
  - apps/board/src/lib/task.ts
  - apps/board/unit/use-cases.test.ts
  - e2e/seeds/attempt/SEED.md
  - e2e/seeds/attempt/fixture-rounds/0-1/seed-uc1-result.json
  - e2e/seeds/attempt/fixture-rounds/0-1/seed-uc2-result.json
  - e2e/seeds/attempt/fixture-rounds/1-1/seed-uc1-result.json
  - e2e/seeds/attempt/fixture-rounds/1-1/seed-uc2-result.json
  - e2e/seeds/attempt/fixture-rounds/1-1/seed-uc3-result.json
  - e2e/seeds/attempt/fixture-rounds/2-1/seed-uc1-result.json
  - e2e/seeds/attempt/fixture-rounds/2-1/seed-uc2-result.json
  - e2e/seeds/attempt/fixture-rounds/2-1/seed-uc3-result.json
  - e2e/seeds/attempt/make.ts
  - e2e/seeds/attempt/results-arg.ts
  - e2e/seeds/attempt/results-taken.ts
  - e2e/seeds/attempt/results.ts
  - e2e/seeds/attempt/taken.ts
  - packages/domain/src/acceptance-spend.ts
  - tickets/1962/cases.md
  - tickets/1962/cases.steps.json
  - tickets/1962/design.md
landed: 2026-12-29
domain:
  - Use case
  - Acceptance round
  - Acceptance execution
  - Acceptance result
  - Attempt
  - Ticket
  - Verify directory
  - Attempt seed
summary: "Each use case's title line in the Use cases view now carries one red,
  green, or hollow square per acceptance round of its attempt, oldest first,
  with a dashed outline for stale rounds. The squares stream in after the page
  from a promise that is started but not awaited, so the page's own render is
  unchanged; a new `readRounds` reads only each round's `*-result.json` files
  and matches cases by name and occurrence rather than by line key. The
  `attempt` seed gained a `rounds?: yes` parameter that writes three rounds for
  testing."
---

# #1962 Each use case shows one red or green square per acceptance round

- [design.md](design.md)
- [cases.md](cases.md)
