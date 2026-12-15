---
ticket: 1775
title: "fix(cli): report opens with heading(), keeps every line in a section,
  and draws most-fix-rounds as a list of things"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.593744
  estimated: 0
  unpriced: 1
files:
  - apps/cli/src/report.ts
  - apps/cli/unit/report.test.ts
  - tickets/1775/design.md
landed: 2026-12-14
domain:
  - report
  - renderReport
  - heading
  - section
  - tickets section
  - things (list-of-things renderer)
  - most fix rounds block
  - table
  - recovered block
  - unread block
  - usage refusal line
summary: "`lingtai report` now draws its opening line through `heading()`, folds
  the skipped-attempts sentence into the tickets section as a fact, and draws
  most-fix-rounds as a list of things, with the muted ticket id passed as the
  name so `thing()` wraps it in accent. The recovered and unread blocks become
  tables, and the usage refusal gets a `✗`. This is layout only: figures,
  `--json`, and `output.ts` are unchanged."
---

# #1775 fix(cli): report opens with heading(), keeps every line in a section, and draws most-fix-rounds as a list of things

- [design.md](design.md)
