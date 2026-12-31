---
ticket: 2008
title: "pr-fix for PR #2006: CI red in integration (sqlite), integration (postgres)"
kind: lingtai:pr-fix
mode: brief
attempts: 1
spend:
  reported: 1.317169
  estimated: 0
  unpriced: 1
files:
  - packages/verify/integration/align.test.ts
  - packages/verify/integration/picture.test.ts
  - packages/verify/integration/static-page.test.ts
  - packages/verify/src/playwright.ts
  - tickets/2008/design.md
landed: 2026-12-30
domain:
  - verify integration tests
  - static-page integration test
  - picture integration test
  - align integration test
  - unstyled integration test
  - playwright page driver (USES_SCRIPT, settle)
  - stylesheet usage detection (unstyled check)
  - allure before-screenshot attachments
  - design note tickets/2008
summary: "Fixed four red integration tests on PR #2006 (sqlite and postgres
  legs) without changing the settle or run logic: the static-page test now
  expects the click's before-screenshot (5 PNGs), the picture fixture gets text
  that survives the click, the align stub matches the heading role instead of a
  name regex, and playwright's USES_SCRIPT resolves @import hrefs against their
  parent sheet so a missing imported stylesheet is named. The design note is at
  tickets/2008/design.md; this record does not report a local test run."
---

# #2008 pr-fix for PR #2006: CI red in integration (sqlite), integration (postgres)

- [design.md](design.md)
