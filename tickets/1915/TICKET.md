---
ticket: 1915
title: "recipe chapter shows a LocalLibrary recipe with verify:, acceptance: and
  ticket:, and is one chapter long"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 2.813776
  estimated: 0
  unpriced: 3
files:
  - apps/site/unit/docs.test.ts
  - doc/recipe.md
  - packages/recipe/unit/recipe-page.test.ts
  - tickets/1915/design.md
landed: 2026-12-21
domain:
  - Recipe
  - Recipe chapter
  - Step
  - Router (proposed)
  - Judge (acceptance-red)
  - Ticket key
  - Acceptance key
  - Verify block
  - Verify environment (web)
  - LocalLibrary project
  - Example recipe
summary: "The recipe chapter (doc/recipe.md) now shows the Express LocalLibrary
  recipe from the 0.17.0 acceptance run instead of Chapter Garden, with the
  optional ticket:, acceptance: and verify: keys and the acceptance-red judge.
  It describes nine steps and a router, and replaces the Lingtai appendix with a
  link to doc/examples/lingtai-recipe.yml, with a unit assertion capping the
  prose at 900 words."
---

# #1915 recipe chapter shows a LocalLibrary recipe with verify:, acceptance: and ticket:, and is one chapter long

- [design.md](design.md)
