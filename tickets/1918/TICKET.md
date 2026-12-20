---
ticket: 1918
title: "verify: a case's `open /path` goes to that path on the application,
  whatever path `open:` carries"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.347742
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/verify-init.ts
  - doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md
  - packages/verify/src/environment.ts
  - packages/verify/src/run.ts
  - packages/verify/unit/run.test.ts
  - tickets/1918/design.md
landed: 2026-12-20
domain:
  - case path
  - open step
  - taken-when
  - RunningEnvironment.base
  - "environment open: field"
  - base URL
  - verify runner (@lingtai/verify)
  - verify init drafting schema
  - ADR 0132 §6
  - ready URL
  - broken step
summary: "A case's `open /path` now resolves with URL semantics against the
  application's origin, so `open: http://host/catalog/` plus `open
  /catalog/books/` loads `/catalog/books/` instead of `/catalog/catalog/books/`.
  A path without a leading slash resolves against `open:` itself, and a path
  that lands on another origin is `broken`; the taken-when lookup uses the same
  helper, and ADR 0132 §6, the `verify init` field description and the runner
  docs were updated to match."
---

# #1918 verify: a case's `open /path` goes to that path on the application, whatever path `open:` carries

- [design.md](design.md)
