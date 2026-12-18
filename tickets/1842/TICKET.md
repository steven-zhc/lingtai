---
ticket: 1842
title: lingtai now's usage says what it does and names both arguments, and the
  project may be left out when only one is registered
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.799555
  estimated: 0
  unpriced: 3
files:
  - apps/cli/src/cli.ts
  - apps/cli/src/commands.ts
  - apps/cli/src/pr.ts
  - apps/cli/unit/answer-cli.test.ts
  - doc/cli.json
  - doc/cli.md
  - tickets/1842/design.md
landed: 2026-12-18
domain:
  - now command
  - NOW_USAGE
  - chooseProject
  - usage text (commands.ts now entry)
  - doc/cli.json
  - doc/cli.md
  - answer-cli tests
summary: "`lingtai now` now has an optional project argument, which defaults to
  the only registered project through `pr.chooseProject`, and every usage
  refusal prints one shared `NOW_USAGE` string that says what `now` does and
  names both `<project>` and `--issue <n>`. The issue is checked before the
  project is resolved, and `chooseProject` takes an optional command-name
  parameter so its refusal names `now` and the other callers stay unchanged."
---

# #1842 lingtai now's usage says what it does and names both arguments, and the project may be left out when only one is registered

- [design.md](design.md)
