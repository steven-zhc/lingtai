---
ticket: 1922
title: "add: accepting the defaults at a terminal runs the trial build, and
  --defaults still does not"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 1.341278
  estimated: 0
  unpriced: 1
files:
  - apps/cli/unit/add.test.ts
  - apps/cli/unit/local-project-list.test.ts
  - packages/setup/src/project-list.ts
  - packages/setup/src/project-preview.ts
  - packages/setup/src/setup-list.ts
  - packages/setup/unit/project-preview.test.ts
  - packages/setup/unit/setup-list.test.ts
  - tickets/1922/design.md
landed: 2026-12-20
domain:
  - add
  - SetupInput
  - DefaultsMode
  - runSetupList
  - trial entry (systemDefault)
  - project-preview
  - preview row (because)
  - trial port
summary: "Accepting the defaults switch at a terminal now runs the trial build,
  with its keep/edit/drop loop, while --defaults and no-terminal runs still skip
  it (#436). The fix splits the --defaults flag from the switch: SetupInput gets
  an optional switchedOn, DefaultsMode gets a separate flag field, and the
  trial's systemDefault answers yes only when there is a terminal and no flag."
---

# #1922 add: accepting the defaults at a terminal runs the trial build, and --defaults still does not

- [design.md](design.md)
