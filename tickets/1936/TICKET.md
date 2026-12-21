---
ticket: 1936
title: "verify: an open step whose page answers 404 or 500 is red, naming the
  status and the URL"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 0.900288
  estimated: 0
  unpriced: 1
files:
  - apps/cli/unit/verify-machine.test.ts
  - apps/cli/unit/verify-run-seed.test.ts
  - packages/verify/src/playwright.ts
  - packages/verify/src/ports.ts
  - packages/verify/src/run.ts
  - packages/verify/unit/run.test.ts
  - packages/verify/unit/translation.test.ts
  - tickets/1936/design.md
landed: 2026-12-21
domain:
  - Page
  - open step
  - step result
  - Playwright adapter
  - verify runner
  - case
summary: An `open` step whose main document answers 4xx or 5xx now fails (red,
  not broken) at that line, with a message naming the status and the resolved
  URL, instead of passing and failing later. The Page port's `goto` now returns
  `{ note, status }`, with the status taken from Playwright's `Response`. A null
  response, such as a same-document navigation, still passes, and the 400
  threshold lives in the runner rather than the adapter.
---

# #1936 verify: an open step whose page answers 404 or 500 is red, naming the status and the URL

- [design.md](design.md)
