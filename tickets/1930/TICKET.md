---
ticket: 1930
title: "events: ProjectRemoved exists, a removed project is on no list, and no
  add path takes its name again"
kind: feature
mode: brief
attempts: 5
spend:
  reported: 20.971247
  estimated: 0
  unpriced: 9
files:
  - apps/board/src/app/setup/repository/read/page.tsx
  - apps/board/src/app/setup/repository/view.ts
  - apps/board/src/lib/history.ts
  - apps/board/unit/history.test.ts
  - apps/board/unit/pending.test.tsx
  - apps/board/unit/queue-early.test.ts
  - apps/board/unit/refused-unreadable.test.ts
  - apps/cli/integration/init.test.ts
  - apps/cli/src/add.ts
  - apps/cli/src/first-project.ts
  - apps/cli/src/init.ts
  - apps/cli/test/local-setup-world.ts
  - apps/cli/unit/add.test.ts
  - apps/cli/unit/conduct-continuing.test.ts
  - apps/cli/unit/conduct-ownerless.test.ts
  - apps/cli/unit/first-project.test.ts
  - apps/cli/unit/init.test.ts
  - apps/cli/unit/run-continuing.test.ts
  - apps/cli/unit/run-ownerless.test.ts
  - apps/cli/unit/status.test.ts
  - doc/events.json
  - doc/reference.md
  - packages/conductor/src/add-from-page.ts
  - packages/conductor/src/onboard.ts
  - packages/conductor/src/pick-repository.ts
  - packages/conductor/test/one-attempt.ts
  - packages/conductor/unit/add-from-page.test.ts
  - packages/conductor/unit/github-client-for.test.ts
  - packages/conductor/unit/pick-repository.test.ts
  - packages/daemon/integration/converge.test.ts
  - packages/daemon/integration/injected-store.test.ts
  - packages/daemon/integration/reconcile-environments.test.ts
  - packages/daemon/integration/reconcile.test.ts
  - packages/daemon/unit/clients-for-projects.test.ts
  - packages/daemon/unit/continued-is-read.test.ts
  - packages/daemon/unit/converge-approved-label.test.ts
  - packages/daemon/unit/converge-foreign-label.test.ts
  - packages/daemon/unit/converge-ownerless.test.ts
  - packages/daemon/unit/converge-refs.test.ts
  - packages/daemon/unit/converge-write-and-record.test.ts
  - packages/daemon/unit/decisions-over-a-recorded-stream.test.ts
  - packages/daemon/unit/owed-landings.test.ts
  - packages/daemon/unit/reconcile-release.test.ts
  - packages/daemon/unit/reconcile-ticket-version.test.ts
  - packages/domain/scripts/events.ts
  - packages/domain/src/events.ts
  - packages/domain/src/project.ts
  - packages/project/src/change.ts
  - packages/project/src/commands.ts
  - packages/project/src/local.ts
  - packages/project/unit/removed.test.ts
  - packages/recipe/src/write.ts
  - packages/setup/src/apply-setup.ts
  - packages/setup/src/list-repositories.ts
  - packages/setup/unit/apply-setup.test.ts
  - packages/setup/unit/list-repositories.test.ts
  - tickets/1930/design.md
landed: 2026-12-21
domain:
  - ProjectRemoved
  - ProjectState
  - ProjectConfigured
  - RegisterAnswer
  - Recipe
  - ListedRepository
  - Project
summary: "Adds a `ProjectRemoved { project, by, archive }` event that reduces a
  project to a removed state, so it drops off every project list and no add path
  or registration can reuse its name, with the refusal naming the archive. Per
  ADR 0128 §9 a removed name is never reused, and nothing on the log is cut; the
  board is left unchanged until #1932 removes the project's rows."
---

# #1930 events: ProjectRemoved exists, a removed project is on no list, and no add path takes its name again

- [design.md](design.md)
