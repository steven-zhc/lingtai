---
name: attempts-past-admit
description: A team project with two tickets whose attempts ran past admit — one passed through review and waits at proposed with a long worktree path on its admit row, one whose build went red with a 600-character evidence line that has no spaces.
params:
  project: the project's name, for example demo
---

Run this from this directory, once, with the project's name:

    node make.ts --project demo

It registers the project and writes its recipe under `LINGTAI_HOME` (as the `project` seed does), then makes two
tickets, #201 and #202. Each gets a `TicketClaimed` on its ticket stream, and the `runId` that claim names is the
`pass-` stream the steps go on.

- **#201** passed every step through review: `admit` (its worktree action's evidence is a path well over 100
  characters long), `prepared`, `implement`, `build`, `review`, each a `StepStarted` and a `StepEnded` that accepted.
  It ends on a `StepStarted` for `proposed` that nothing ends, so it waits there.
- **#202** went red at `build`: the `StepEnded`'s verdict is refused, and the action's evidence is exactly 600
  characters with no space in them. The attempt stops there.

What `taken-if:` reads back: each ticket's `TicketClaimed` names a `runId`; that `pass-` stream must hold #201's
`StepEnded` rows through `review` and a last `StepStarted` for `proposed`, and #202's refused `build` whose evidence is
600 characters with no whitespace; both `admit` rows must carry a path over 100 characters.

Why events are appended: the API and the CLI start a conductor pass and a real agent, and no conductor function
records a step on its own, so there was no earlier way to make a step; the `StepStarted` and `StepEnded` payloads are
checked by `parsePayload` before they are written. Seeds are not idempotent: a second run on the same project fails at
the first append. A refusal exits 2 with a usage line; read it and run again with the flag it names.

taken-if: node taken.ts
