The ticket already gives the shape: four line-level fixes to a document that is nearly done. This note covers only what the ticket does not.

## Where the file comes from

- **The previous attempt is not on this worktree's `HEAD`.** `agent/404` (`d035572a`) is not an ancestor of `HEAD` (`2c061f7d`), and `doc/design/the-waiting-lane.md` does not exist here.
- **Bring in that one file, and nothing else from the branch:**

      git checkout agent/404 -- doc/design/the-waiting-lane.md

- **Leave `tickets/404/design.md` behind.** The branch also adds it, but it is the previous pass's design note and not part of the deliverable.
- **Do not rebase onto or merge `agent/404`.** Its base (`15040829`) is behind `main`, and only this file is wanted.

## The four edits, checked against `d035572a`

The line numbers in the ticket match that commit:

1. **`:51`, the `Judgement.Routed{findings}` row.** It says `review` *"passes carrying findings"*. Widen the produced-by cell to name both arrivals:
   - `carriesACriterion` false (`pass-steps.ts:895-901`)
   - `arrival.unreadable` (`pass-steps.ts:885-894`)
   
   In both, `findings` is empty, so the default cell becomes **approve** (`conduct.ts:3299-3302`). Add the new open question at the end of the document; the table must not answer it.
2. **`:182`.** Change `../decisions-archive/0108-…` to `../decisions/0108-a-refusal-buys-a-round.md`, which exists.
3. **`:292`, open question 6.**
   - Replace *"nothing is appended to its own stream"* with: `release(reason)` (`conduct.ts:3631`) appends `WorkItemReleased` (`conduct.ts:1057-1095`). There is still no `WorkItemBlocked`.
   - Add that, since #405, a refused dispatch pauses the conductor and the item stays Queued. Read #405's landed code before writing that sentence, and cite its `file:line`.
4. **`:49`, the `Judgement.Gate` (at `proposed`) row.** Add `watch:` to the produced-by cell, citing:
   - `watchPlugin.at` (`recipe.ts:726`)
   - `watch-action.ts:83`, with `then` defaulting to `request-approval` (`recipe.ts:713`)
   - `heldAt` (`action.ts:795-810`)
   
   It reaches the same `held` ending at `pass.ts:1754-1756`. Open question 2 can then point to the row instead of being the only place that says this.

## Before committing

Re-check each `file:line` you add against `main` as it is in this worktree, not as it was in the review, since the code may have moved since `e366100a`. This is a prose-only change, so `pnpm fmt:check` and `pnpm lint` are the whole check.
