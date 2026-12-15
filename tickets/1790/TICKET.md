---
ticket: 1790
title: "fix(cli): env list draws its facts and table inside a section"
kind: tech-debt
mode: brief
attempts: 1
spend:
  reported: 1.266692
  estimated: 0
  unpriced: 1
files:
  - apps/cli/integration/env.test.ts
  - apps/cli/src/env.ts
  - apps/cli/unit/layout-625.test.ts
  - tickets/1790/design.md
landed: 2026-12-15
domain:
  - env list
  - renderEnvList
  - formatEnvList
  - envListJson
  - section
  - keyValues
  - table
summary: The `lingtai env list` output now draws its file and names facts as a
  key/value block and its NAME/LAYER table inside `section('env <project>')`, so
  every line is indented from `output.ts`; values are still never shown and
  `--json` is unchanged. The decision taken was to make `project` a required
  argument of `renderEnvList` and `formatEnvList`, since a section needs a
  title, and to subtract the two-column section indent from the table's width
  budget.
---

# #1790 fix(cli): env list draws its facts and table inside a section

- [design.md](design.md)
