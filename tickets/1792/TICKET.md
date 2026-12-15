---
ticket: 1792
title: "fix(cli): start and daemon draw each project's filter as key/value and a
  bad recipe as a ✗ thing"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.190482
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/cli.ts
  - apps/cli/src/daemon.ts
  - apps/cli/unit/projects-section.test.ts
  - packages/conductor/src/filter.ts
  - packages/conductor/src/index.ts
  - packages/conductor/unit/filter.test.ts
  - tickets/1792/design.md
landed: 2026-12-15
domain:
  - Project
  - Recipe filter
  - Conductor
  - Daemon
  - CLI output renderer (Thing)
summary: "`lingtai start` and `lingtai daemon` now draw each project's filter
  through the shared `things`/`section` renderer under a `Projects` heading,
  instead of hand-padded strings. The conductor's
  `describeFilter`/`describeFilters` return plain `{ name, failed, facts }`
  records rather than lines, so the conductor never imports `apps/cli`. A bad
  recipe shows a `✗` name with its reason as the first fact, the daemon's notice
  sentences are no longer muted, and `✓ started` prints for both commands.
  `filterFacts` is unchanged because `lingtai status` reads it."
---

# #1792 fix(cli): start and daemon draw each project's filter as key/value and a bad recipe as a ✗ thing

- [design.md](design.md)
