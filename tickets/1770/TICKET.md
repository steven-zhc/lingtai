---
ticket: 1770
title: "feat(verify): verify init writes a generic e2e/example.md where none is
  there, and the cases agent is shown it in its place"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.258652
  estimated: 0
  unpriced: 4
files:
  - apps/cli/assets/e2e/example.md
  - apps/cli/src/verify-init.ts
  - apps/cli/unit/example-template.test.ts
  - apps/cli/unit/verify-init.test.ts
  - apps/release/integration/build.test.ts
  - apps/release/src/build.ts
  - packages/actions/src/acceptance-action.ts
  - packages/actions/unit/acceptance-action.test.ts
  - packages/conductor/src/conduct.ts
  - packages/conductor/src/verify-cases.ts
  - packages/conductor/unit/step-matrix.test.ts
  - packages/recipe/src/example-template.ts
  - packages/recipe/src/index.ts
  - tickets/1770/design.md
landed: 2026-12-14
domain:
  - verify init
  - verify.example
  - e2e/example.md template
  - EXAMPLE_TEMPLATE constant
  - acceptance cases agent prompt
  - acceptanceText
  - readExampleIn
  - release build
  - "@lingtai/recipe"
summary: "`verify init` now writes a generic `e2e/example.md` template at
  `verify.example` when no file is there, and the cases agent is shown that
  template instead of the one-sentence fallback when a project has no example.
  The decision: the template path is a dependency-free constant in
  `@lingtai/recipe`, copied by the release build; a file already at the path is
  never replaced, and a failure to read the template is reported as an error,
  not a silent fallback."
---

# #1770 feat(verify): verify init writes a generic e2e/example.md where none is there, and the cases agent is shown it in its place

- [design.md](design.md)
