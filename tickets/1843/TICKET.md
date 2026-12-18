---
ticket: 1843
title: "sandbox: a recipe's `run:` commands and the base check run outside the
  sandbox, given only the project's declared variables"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 4.939225
  estimated: 0
  unpriced: 3
files:
  - apps/board/src/lib/sandbox-view.ts
  - apps/board/unit/sandbox-view.test.tsx
  - apps/cli/src/pr-ports.ts
  - apps/cli/unit/verify-environment-env.test.ts
  - packages/actions/src/from-recipe.ts
  - packages/actions/src/index.ts
  - packages/actions/src/process-action.ts
  - packages/actions/unit/flaky-rerun.test.ts
  - packages/actions/unit/sandboxed-run.test.ts
  - packages/conductor/src/base-check.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/pr-build.ts
  - packages/conductor/src/sandbox-decision.ts
  - packages/conductor/src/sandbox-record.ts
  - packages/conductor/unit/base-check-question.test.ts
  - packages/conductor/unit/base-check.test.ts
  - packages/conductor/unit/host-spawn-environment.test.ts
  - packages/conductor/unit/sandbox-decision.test.ts
  - packages/conductor/unit/sandbox-record.test.ts
  - packages/domain/src/events.ts
  - packages/recipe/src/recipe.ts
  - packages/recipe/src/verify-block.ts
  - packages/recipe/unit/verify-block.test.ts
  - tickets/1843/design.md
landed: 2026-12-18
domain:
  - "run: action"
  - base check
  - sandbox decision
  - sandbox record (board boundary row)
  - verify environment
  - recipe resolution (sandbox.required)
  - agent-env declared variables
  - agent sandbox (RunSandbox)
summary: "A recipe's `run:` commands and the base check now run on the host, not
  inside the sandbox, and only agents are wrapped. They get the six carried
  environment names plus their declared variables, never a `LINGTAI_*` name. The
  decision also drops the `sandbox.required: true` refusal of `verify:`, deletes
  `makeRunSandbox`, and refuses a declared `LINGTAI_*` key in a verify
  environment's `env:` at resolve."
---

# #1843 sandbox: a recipe's `run:` commands and the base check run outside the sandbox, given only the project's declared variables

- [design.md](design.md)
