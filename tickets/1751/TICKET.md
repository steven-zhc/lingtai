---
ticket: 1751
title: "feature(verify): a case opens a page at a window size, do: open /path at
  W×H, by code and with no model"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 1.296128
  estimated: 0
  unpriced: 1
files:
  - apps/cli/unit/verify-machine.test.ts
  - e2e/example.md
  - packages/verify/src/cases.ts
  - packages/verify/src/index.ts
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/src/window.ts
  - packages/verify/unit/parse-cases.test.ts
  - packages/verify/unit/run.test.ts
  - tickets/1751/design.md
landed: 2026-12-12
domain:
  - verify
  - cases parser (open step)
  - run (open step)
  - Page port (setViewport)
  - Playwright adapter
  - browser context (per use case)
  - e2e/example.md
  - ADR 0132 §2
summary: "Added `do: open /path at <W>×<H>` (or `at <W>`, height 720) to the
  verify case parser, so an acceptance case can open a page in a window of a set
  size by code with no model call. Every case still starts at 1280×720, a size
  holds until the next `open` that names one, and an `open … at` line the parser
  cannot read is refused with the accepted form instead of falling back to a
  model `do:`."
---

# #1751 feature(verify): a case opens a page at a window size, do: open /path at W×H, by code and with no model

- [design.md](design.md)
