---
ticket: 1990
title: "docs: a fault in the acceptance tooling is said on the ticket and the
  PR, not filed"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 1.069467
  estimated: 0
  unpriced: 1
files:
  - doc/acceptance.md
  - doc/plugins/judge.md
  - doc/plugins/verify.md
  - doc/seeds.md
  - doc/when-it-fails.md
  - tickets/1990/design.md
landed: 2026-12-29
domain:
  - doc/acceptance.md
  - doc/when-it-fails.md
  - doc/seeds.md
  - doc/plugins/judge.md
  - doc/plugins/verify.md
  - blockedWords
  - reportLink
summary: "Five guide pages that said a tooling fault is filed as a held bug now
  say what a person sees instead: which line was not checked, whose fault it is
  (the project's seed by name, or Lingtai's), and that the ticket goes on with
  the line counted as blocked. Nothing is filed; where the fault is Lingtai's,
  the page notes the Report it to Lingtai link (#1991), and verify.md's citation
  to a removed file was replaced with blocked-line.ts:145 (blockedWords) and
  pr-description.ts:112."
---

# #1990 docs: a fault in the acceptance tooling is said on the ticket and the PR, not filed

- [design.md](design.md)
