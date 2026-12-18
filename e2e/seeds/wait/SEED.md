---
name: wait
description: A ticket whose attempt stopped at a red build and was handed to a person — the question, and the decisions a person is offered.
needs: [attempt]
params:
  project: the project's name, for example demo
  ticket: the ticket's number, the one the attempt seed was given, for example 1
  reason?: the red build's output a person is shown; it must be the evidence the attempt was made with, so leave it out and set the attempt's --evidence instead
---

Run this from this directory, once the ticket's attempt has stopped at a red build:

    node make.ts --project demo --ticket 1

The attempt is the one `node ../attempt/make.ts --project demo --ticket 1 --red build` leaves. The seed appends what the
conductor appends when it routes a red build to a person: a `ProposalRouted` on the `pass-` stream (the offer, the
reply and the decision, derived by `offerFor`, `decideRoute` and `routeNext`, and naming the red `StepEnded` rather than
repeating its output), then the ticket's `WaitStarted` through `holdTicketEffect`, the call `conduct.ts` makes. The wait's
reason is `ProposedEscalated` for a `BuildRed`, so the task page draws the five decisions that reason allows: fix the
refusal, redo the step, start a new attempt, edit the body and start a new attempt, and close. None is *approve*:
nothing is merged over a red build.

A build red has one candidate left once its fix rounds are spent, so the conductor asks no judge and the reply is
`NotAsked`; the seed writes that, not a judge's pick. The command exits 2 naming the case when the ticket has no claim
or no attempt, when the attempt is still running (`--until`), when it stopped at a red `review` or at nothing red, when
it is already routed, and when `--reason` is not the attempt's own evidence. The `conductor:judge` signoff `StepEnded`
`conduct.ts` appends after a route when the pass ran to a merge is known and not copied: no card reads it.

Seeds are not idempotent: a second wait on the same attempt is refused.

taken-if: node taken.ts --project "$project" --ticket "$ticket" --reason "$reason"
