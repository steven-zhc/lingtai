---
ticket: 1932
title: "projector: ProjectRemoved deletes a project's board and backlog rows,
  and spend and the report keep theirs"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 3.061272
  estimated: 0
  unpriced: 2
files:
  - packages/domain/unit/one-reducer.allowlist.json
  - packages/projector/src/backlog.ts
  - packages/projector/src/task-view.ts
  - packages/projector/unit/declared-shape.test.ts
  - packages/projector/unit/removed-project.test.ts
  - tickets/1932/design.md
landed: 2026-12-21
domain:
  - ProjectRemoved
  - task_view
  - task_view_run
  - task_view_ticket
  - task_view_removed
  - finding_backlog
  - finding_backlog_run
  - finding_backlog_removed
summary: "The projector's `task_view` and `finding_backlog` reduces now handle
  `ProjectRemoved` by deleting the removed project's rows from their own tables
  and recording the removal in a per-projection `*_removed` table, so later
  events of that project are dropped and a rebuild matches the incremental
  result. Decision: `spend` and `ticket_report` keep every row, because spend is
  summed by the day ceiling and the report reads all work landed, and a removed
  project's name is never reused (ADR 0128 §9), so no removal mark is needed
  there."
---

# #1932 projector: ProjectRemoved deletes a project's board and backlog rows, and spend and the report keep theirs

- [design.md](design.md)
