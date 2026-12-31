---
ticket: 2004
title: "verify: the page can say which of its stylesheets did not load"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 3.424397
  estimated: 0
  unpriced: 5
files:
  - apps/cli/unit/verify-machine.test.ts
  - apps/cli/unit/verify-run-seed.test.ts
  - packages/verify/integration/unstyled.test.ts
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/stylesheets.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/translation.test.ts
  - packages/verify/unit/unstyled.test.ts
  - tickets/2004/design.md
landed: 2026-12-30
domain:
  - Page
  - Page.unstyled
  - stylesheet
  - document
  - PageError
  - unstyledOf
  - stylesheet recorder
  - adapt
summary: Added `Page.unstyled()` to the verify port, which returns the first
  stylesheet the current document uses that did not load (flagged as the
  application's own or another server's), or null. The page adapter records
  stylesheet request outcomes per document, where a document number advances
  only on a navigation response that replaces the document, so `pushState`,
  popups and earlier documents do not leak into the answer. The decision logic
  is a pure function, and the Playwright listeners stay synchronous to keep the
  async ratchet at zero.
---

# #2004 verify: the page can say which of its stylesheets did not load

- [design.md](design.md)
