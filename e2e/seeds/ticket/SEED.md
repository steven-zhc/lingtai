---
name: ticket
description: A ticket on a project, claimed so it is on the board; it has no attempt until the attempt seed gives it one.
needs: [project]
params:
  project: the project's name, for example demo
  number: the ticket's number; a project's tickets are numbered from 1 in the order they are made, so the first is 1 and the next 2
  title?: the ticket's title; left out, the board falls back to the issue number
  kind?: the ticket's kind label; left out, feature
run: node make.ts --project "$project" --number "$number" --title "$title" --kind "$kind"
taken-if: node taken.ts --project "$project" --number "$number" --title "$title"
---

`run:` is `node make.ts --project "$project" --number "$number" --title "$title" --kind "$kind"`, run from this
directory once per ticket. It opens the ticket in the project's own ticket table, which numbers it, and then writes one `TicketClaimed` on
the ticket's stream. A number that is not the one the table gives next is refused, naming the one to ask for. The `runId` that claim names is the `pass-` stream the
`attempt` seed puts the steps on. It answers `is_error` naming the `project` seed to run first when the project is not registered: the project is
never made here. A refusal at the flags answers `is_error` with a usage line. Seeds are not idempotent: a ticket that is
already claimed is not claimed twice.

Lingtai calls `run:` and `taken-if:` with the params as environment variables and reads the last line each prints to
stdout, one JSON object: `run:` answers `{"made": true, "message": …}`, `taken-if:` answers `{"taken": true|false,
"message": …}`, and either answers `{"is_error": true, "message": …}` when it could not do what it was asked.
