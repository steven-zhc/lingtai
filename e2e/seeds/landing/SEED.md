---
name: landing
description: A ticket whose attempt went through proposed and merge and landed, so the task page shows it landed.
needs: [attempt]
params:
  project: the project's name, for example demo
  ticket: the ticket's number, the one given to the attempt seed, for example 1
---

Run this from this directory after `attempt --until review`, once per ticket:

    node make.ts --project demo --ticket 1

It takes the attempt the way a clean landing goes: `proposed` ends with nothing declared, `merge` begins and ends with
one action that integrated and the attempt's receipt (`RunFinished`) closes it, and the ticket lands on `lingtai-base` at a fixed merge commit. Three streams are
appended: the `pass-` stream the ticket's claim names (`StepEnded` of `proposed`, `StepStarted` and `StepEnded` of
`merge`, then `RunFinished`, without which the attempt still reads `running`), the integration lane (`IntegrationAttempted` and `IntegrationSucceeded`, both, so the landing is neither in
flight nor owed), and the ticket's own (`TicketLanded`, through the conductor's `landTicketEffect`). Nothing is
written after `TicketLanded`: with no `end:` declared a real landing writes no `EndActionsResolved`, and merged work
is never released.

No draft PR is made; a landed ticket's link to one is `pr-history`'s, and the task page does not need it.

The command exits 2 naming `attempt --until review` when the attempt is anything else (none, an earlier `--until`,
a `--red`, or already past `proposed`), and exits 1 saying the ticket is already landed when it is, writing nothing
in either case. Seeds are not idempotent.

taken-if: node taken.ts --project "$project" --ticket "$ticket"
