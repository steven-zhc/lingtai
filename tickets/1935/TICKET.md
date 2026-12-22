---
ticket: 1935
title: "site test: the every-published-page project-block test draws only pages
  with a project marker, not all 320 docs"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.017041
  estimated: 0
  unpriced: 1
files:
  - apps/site/unit/project-tabs.test.tsx
  - tickets/1935/design.md
landed: 2026-12-21
domain:
  - project-tabs test
  - every-published-page test
  - published doc page
  - project block
  - project marker
  - remarkProjectTabs
summary: The "every published page" test in apps/site/unit/project-tabs.test.tsx
  now skips any doc whose body does not match /site:\s*project/ before calling
  draw, so it checks only the pages that carry a project marker instead of all
  320 files under doc/. The decision was to use that loose, whitespace-tolerant
  pattern, which matches the build parser, rather than a literal includes, and
  to leave testTimeout and the unit project's timeout unchanged.
---

# #1935 site test: the every-published-page project-block test draws only pages with a project marker, not all 320 docs

- [design.md](design.md)
