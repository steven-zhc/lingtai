---
ticket: 1928
title: "0128: a project is removed by one event, and every read of its streams
  starts after it"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 0.766881
  estimated: 0
  unpriced: 1
files:
  - doc/decisions/0124-a-stream-fold-is-cached-as-a-snapshot.md
  - doc/decisions/0128-the-project-aggregate-holds-every-project-fact.md
  - tickets/1928/design.md
landed: 2026-12-21
domain:
  - Project
  - ProjectRemoved event
  - prj- stream
  - ticket- stream
  - pr- stream
  - bkl- stream
  - int- stream
  - pass- and chat- streams
  - "@lingtai/project"
  - task_view projection
  - finding_backlog projection
  - spend projection
  - ticket_report projection
  - snapshot
  - removed/ archive
  - project env file
  - project lock files
summary: ADR 0128 gains §9 deciding that `lingtai remove <name>` ends a project
  with one `ProjectRemoved` event on `prj-{project}`, that every read of the
  project's streams starts after it, and that its files move to `removed/` while
  a re-added name is a new project. The opening paragraph and stream table
  mention the removal, and ADR 0124 §8 gets one sentence voiding snapshots at or
  before that event.
---

# #1928 0128: a project is removed by one event, and every read of its streams starts after it

- [design.md](design.md)
