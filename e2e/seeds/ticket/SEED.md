---
name: ticket
description: A ticket on a project, claimed so it is on the board; it has no attempt until the attempt seed gives it one.
needs: [project]
params:
  project: the project's name, for example demo
  number: the ticket's number; a project's tickets are numbered from 1 in the order they are made, so the first is 1 and the next 2
  title: the ticket's title; left out, the board falls back to the issue number
  kind: the ticket's kind label; left out, feature
---

Run this from this directory, once per ticket, with the project's name and the ticket's number:

    node make.ts --project demo --number 1 --title "A ticket waiting at proposed" --kind feature

It opens the ticket in the project's own ticket table, which numbers it, and then writes one `TicketClaimed` on
the ticket's stream. A number that is not the one the table gives next is refused, naming the one to ask for. The `runId` that claim names is the `pass-` stream the
`attempt` seed puts the steps on. It exits 2 naming `project` when the project is not registered: the project is
never made here. A refusal at the flags exits 2 with a usage line. Seeds are not idempotent: a ticket that is
already claimed is not claimed twice.

taken-if: node taken.ts --project {param:project} --number {param:number} --title {param:title}
