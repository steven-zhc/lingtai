---
ticket: 2003
title: "verify: an action keeps a picture of the page before it, with a mark on
  what it acted on"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 2.832798
  estimated: 0
  unpriced: 2
files:
  - packages/verify/integration/picture.test.ts
  - packages/verify/src/allure.ts
  - packages/verify/src/marks.ts
  - packages/verify/src/picture-scripts.ts
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/result.ts
  - packages/verify/src/run.ts
  - packages/verify/unit/allure.test.ts
  - packages/verify/unit/marks.test.ts
  - packages/verify/unit/run.test.ts
  - tickets/2003/design.md
landed: 2026-12-30
domain:
  - Page
  - Page.picture
  - doInstruction
  - Done
  - StepOutcome
  - Marks
  - toAllure
  - Step
summary: "A `do:` on an element now keeps a `before` picture taken just before
  the act, with a mark box on the element it acted on and a plain-words `says`
  line; the picture after the act is unchanged and carries no marks. The
  decision: evidence never stops an act (a failed `before` is dropped and the
  act still runs), an element already in the window is not scrolled to, and
  `scroll` and no-element acts get no `before`."
---

# #2003 verify: an action keeps a picture of the page before it, with a mark on what it acted on

- [design.md](design.md)
