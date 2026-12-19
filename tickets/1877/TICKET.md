---
ticket: 1877
title: "verify: a check on the page reads the page's text by code, and the
  address only when the description names it"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 3.22269
  estimated: 0
  unpriced: 4
files:
  - apps/cli/unit/verify-machine.test.ts
  - packages/verify/src/cases.ts
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/src/translation.ts
  - packages/verify/unit/parse-cases.test.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1877/design.md
landed: 2026-12-19
domain:
  - verify
  - check step
  - page subject
  - address subject
  - subjectOf classifier
  - Page port (text method)
  - extractor (EXTRACT_SYSTEM)
  - translator RULES
  - parseStep refusal
  - acceptance case (cases.md)
  - 0132 acceptance check design (§2)
summary: "Fixed a verify check so `check: the page contains/does not contain
  \"X\"` reads the page's visible text by code (no model call) instead of the
  page address, which had made present text go red and negative checks go green.
  The address is now read only when the description names it (the address, the
  URL); a model `url` answer for any other description fails the step as a
  misread. The change covers a new subject classifier `subjectOf` in cases.ts, a
  refusal in parseStep for non-contains ops on the page, a new `Page.text()`
  port method using innerText, and runner branching in checkValue, with unit
  tests and a restart required before acceptance runs pick it up (#1858)."
---

# #1877 verify: a check on the page reads the page's text by code, and the address only when the description names it

- [design.md](design.md)
