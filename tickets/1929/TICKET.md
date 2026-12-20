---
ticket: 1929
title: "add: a project whose name is a folder of the Lingtai home is refused by name"
kind: bug
mode: brief
attempts: 1
spend:
  reported: 2.492785
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/app/setup/repository/read/page.tsx
  - apps/cli/src/add.ts
  - apps/cli/src/first-project.ts
  - apps/cli/unit/add.test.ts
  - apps/cli/unit/first-project.test.ts
  - packages/conductor/unit/add-from-page.test.ts
  - packages/env/src/index.ts
  - packages/env/unit/home-folders.test.ts
  - packages/setup/src/apply-setup.ts
  - packages/setup/src/setup-answers.ts
  - tickets/1929/design.md
landed: 2026-12-20
domain:
  - project name
  - LINGTAI_HOME folder list
  - project recipe
  - lingtai add
  - local-directory add
  - board Add form
  - reservedNameRefusal
  - refusalOf
summary: A project name that matches one of the Lingtai home's own folder names
  (env, repos, worktrees, runs, cache, locks, logs, versions, chats, removed,
  browsers) is now refused, case-insensitively and before anything is asked or
  written, by `lingtai add` (GitHub, local-directory and board paths) and by the
  board's Add form. The list lives once in `@lingtai/env`, the refusal sentence
  comes from `reservedNameRefusal` in `@lingtai/setup`, and a source-scanning
  test keeps the list in step with the folders the code builds. Existing
  projects with a reserved name are not refused retroactively.
---

# #1929 add: a project whose name is a folder of the Lingtai home is refused by name

- [design.md](design.md)
