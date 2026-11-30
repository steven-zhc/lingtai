# #1562: seeding a new local project's `steps.end`

## Where the change goes

The close already works (ticket, *Evidence*). Only the seeds change, in five places. Each one copies the GitHub line that already exists beside it.

1. **`packages/setup/src/setup-answers.ts:194-210`**: take the `steps.end` change out of the `github ?` ternary and push it for both targets, keeping the same three cases: `closeOnEnd` writes `END_ACTIONS`, `rewrite` writes `[]`, otherwise nothing. Put it right after `env.plantAt` in both branches so the recipe's key order matches GitHub's. Change the doc comment at `:104` (*"(a GitHub project only)"*) to describe every target.
2. **`packages/setup/src/propose-setup.ts:296-300`**: the `end` proposal becomes `DEFAULT_END` for every target. Reword the comment at `:89` (*"a local project seeds none"*).
3. **`apps/board/src/app/setup/repository/read/actions.ts:63`**: delete the `closeOnEnd: false` override so the local form's own value passes through, as the GitHub branch does at `:46` (`closeOnEnd: form.closeOnEnd`). The page's default then follows without any further change: `view.ts:70` builds the line as `lineOf(proposal.end, (e) => e.length > 0, false)`, and `setup-form.tsx:78` seeds the checkbox with `useState(view.end.value)`. So step 2 alone makes the local box start ticked.
4. **`apps/board/src/app/setup/repository/read/setup-form.tsx:402-423`**: drop the `view.target.kind === 'github' ? … : null` guard. The `<Line>` itself does not change.
5. **`apps/cli/src/first-project.ts:732-735`**: add `{ path: ['steps', 'end'], value: END_ACTIONS }` to the seeds, behind the same `fileText === null` guard the `env.plantAt` seed uses at `:734`. That guard is the CLI's local form of *"a recipe on disk is not reseeded"*. Do not use the `existingRemote` guard on the line above it. Import `END_ACTIONS` from `@lingtai/setup`, which `first-project.ts:41-51` already imports from. Do not inline the literal the way `add-github.ts:501-506` does. Switching `add-github.ts` over to `END_ACTIONS` too is optional and harmless.

Do not touch `end-step.ts`, `tell.ts`, `ticket-store.ts` or `db-tickets.ts`. The ticket's *Watch out* holds: a mechanical close would override a person's "leave the ticket open" and make two writers of one close.

## The trap in the parity test

`add-from-page-equals-add.test.ts` does not read `first-project.ts`'s seeds. `viaAdd` takes the seeds as an argument (`:93-118`), and the local case passes its own literal list (`:206-210`). So you can turn it green by editing only that list and the page, while the CLI still writes no `end:`.

So this ticket needs two changes:

- **In the parity test:** add the `steps.end` seed to the local case's literal list and set `closeOnEnd: true` in its form (`:224`). That proves the page and the CLI's answer list agree.
- **A separate CLI test of `first-project.ts`'s seed list:** the first *Done when* box. It must check two things:
  - a new local directory's written recipe contains `steps.end` = `END_ACTIONS`;
  - a rerun on an existing local recipe does not add it.

  `add-github.test.ts:456-471` (`created` contains `'close the ticket'`, `rerun` does not) is the pattern to copy. Without this test, the parity test proves nothing about the CLI.

## Fixtures that change once

- `packages/setup/unit/setup-answers-order.test.ts:56` and `:120` use a local form with `closeOnEnd: false`. Check whether either one is the local default case. Then:
  - flip a default case to `true` and expect the new change;
  - leave an explicit-`false` case as it is, since it now pins *"unticked writes nothing"*;
  - add a `rewrite = true` local case that expects `steps.end: []`.
- `packages/setup/unit/project-list.test.ts:84` already expects `END_ACTIONS` for a GitHub list. Check whether a local list fixture there should now carry it too.
- `packages/setup/unit/sandbox-step.test.ts:68` sets `closeOnEnd: false` for an unrelated reason. Leave it alone unless it goes red.

## The landing test

Put it in `packages/conductor/unit/attempt-steps.test.ts`, which already has `CLOSE_ON_LANDED` (`:95`) and a landed `EndActionsResolved` (`:2371`). Two choices are not obvious:

- **Set up the project as solo with `source.tickets: db`.** That makes the close go through the channel `ticketsForEffect` returns (`ticket-store.ts:270-277`), not a bare `github.closeIssue`.
- **Spy on that channel's `closeIssue` and assert it is called once.** "Once" is the point: it rules out a second writer of the close.

The integration half would only re-prove the db close path, which already exists. This unit test covers what the ticket changes.

## `doc/solo.md`

Add one line under `:9` (*"A landed ticket is closed."*), saying that a local project set up before this change has no `end:` close. The person can add the two `END_ACTIONS` entries to `~/.lingtai/<project>/recipe.yml` under `steps.end`, or close a landed ticket with `lingtai ticket close <n>`.

No ADR is contradicted: 0130's table already says solo ends *"closed"* (`doc/decisions/0130-a-project-is-solo-or-team.md:44`).

## What the log would show

A reproduction on Foundry after the change would show `EndActionsResolved { outcome: 'landed', actions: [close] }` after `TicketLanded`, then `IssueUpdated { change: 'closed' }`. The bug looks like `TicketLanded` with no `IssueUpdated` after it. A team local project should still show its close coming from the PR sweep, with the landed `close` dropped (`end-step.ts:71-77`).
