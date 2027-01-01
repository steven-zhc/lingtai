---
ticket: 2017
title: "evals: `--adopt` records which version of layout is in use, and a unit
  test holds it to the code"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 4.376366
  estimated: 0
  unpriced: 3
files:
  - CLAUDE.md
  - apps/cli/integration/evals-adopt.test.ts
  - apps/cli/integration/evals-flow.test.ts
  - apps/cli/src/evals/report.ts
  - apps/cli/src/evals/run.ts
  - apps/cli/src/evals/store.ts
  - apps/cli/unit/evals-layout.test.ts
  - apps/cli/unit/evals-run.test.ts
  - evals/adopt.ts
  - evals/unit/adopt.test.ts
  - evals/unit/live.test.ts
  - packages/verify/src/abilities.ts
  - packages/verify/src/index.ts
  - packages/verify/unit/abilities.test.ts
  - tickets/2017/design.md
landed: 2027-01-01
domain:
  - evals
  - layout eval
  - live.json
  - --adopt command
  - full run results
  - evals/adopt.ts
  - evals/unit/live.test.ts
  - packages/verify abilities
  - CLAUDE.md
summary: "`pnpm evals <eval> --adopt <run|none>` now records the prompt and
  model a full run measured in `evals/<eval>/live.json`, committed alone under a
  lock against HEAD, and refuses uncommitted changes, mismatched models, and
  runs the code has moved past. A unit test (`evals/unit/live.test.ts`) fails
  `pnpm test` when a prompt, answer form or model changes without a matching
  `live.json`, and the fields `passed`, `falseAlarms` and `measured` are removed
  from `packages/verify` because `live.json` replaces them. Decision: adopting a
  run is a person's call, while an agent whose change turns the test red may run
  `--adopt none` and must say so in its PR."
---

# #2017 evals: `--adopt` records which version of layout is in use, and a unit test holds it to the code

- [design.md](design.md)
