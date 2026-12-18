---
ticket: 1860
title: "verify: a tab step waits for the tab the page opened to finish its first
  load, up to a bound, instead of reading the open pages once"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.089229
  estimated: 0
  unpriced: 3
files:
  - packages/verify/src/playwright.ts
  - packages/verify/unit/tab.test.ts
  - tickets/1860/design.md
landed: 2026-12-18
domain:
  - tab step
  - verify playwright act
  - awaitOpened
  - TabWatch
  - newestOpened
  - adapter (adapt)
  - PageError
  - settle
summary: A `tab` step in the verify package now waits up to a 15 s bound for the
  tab the page opened to start loading, instead of reading `context.pages()`
  once, which missed popups on a route that `next dev` was still compiling. The
  wait is an exported `awaitOpened` over a small `TabWatch` port, with a request
  listener installed per adapter so a missing tab fails as "no tab opened" and
  an opened but unfinished one fails with its URL; a tab already listed is taken
  without waiting, and unit tests use a fake context without a browser.
---

# #1860 verify: a tab step waits for the tab the page opened to finish its first load, up to a bound, instead of reading the open pages once

- [design.md](design.md)
