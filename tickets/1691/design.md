I've written a short design note below. The ticket already pins most of the change, so the note only adds what it doesn't say: where the new test goes and how to read each fixture. I didn't edit anything in the worktree.

## Design note: #1691

### Where the source change goes
It is two edits in `packages/domain/src/wait-words.ts`, and nothing else changes:
- In `ReviewFindings` (`:282-287`), pass `null` in place of the `findings.length === 0 ? APPROVE_EVERY_STEP_PASSED : null` ternary (`:285`). The local `recommendation` then has no reason to exist.
- In `ReviewEmpty` (`:288-291`), pass `null` as the fourth argument to `judgement`.

`APPROVE_EVERY_STEP_PASSED` (`:45-48`) is left with one use, `SignoffRequired` at `:383`. Keep the constant where it is; don't inline it. The ticket calls `:383` the one place the sentence is true, and the constant's name is what says so.

### Where the table test goes, and how to read a fixture
The fixtures in `apps/board/test/waits.ts:18-25` are event lists (`events: Envelope[]`), not `WaitReason`s. To get each fixture's `diagnosis.recommendation`, fold its events the way the board does. `apps/board/unit/moves-by-wait.test.tsx` already does this:
- `:55-62` feeds a fixture's events through `standingOf` exactly as `loadTask` would.
- `:117-122` walks `WAIT_FIXTURES` and checks that every tag is covered.

Put the new table test in that file, or beside it in `apps/board/unit/`, and use that helper. Don't write a second fold. Folding through the page's own reader is what makes this one test stand for every surface, which is how the ticket's *Edges → Surfaces* line argues.

The assertion runs over every fixture: `recommendation?.action === 'approve'` holds if and only if the fixture is `merge`'s `SignoffRequired` with no findings. The base fixture `signoffrequired` (`moves-by-wait.test.tsx:221`) is what that test already uses for the merge signoff. Before relying on it as the positive case, check in `waits.ts` that its step is `merge` and its pass has no findings. If no fixture is a `merge` signoff with findings, add one so the "with findings does not" half of *Done when* is tested here too.

The chain test from *Done when* goes in `packages/domain/unit/wait-words.test.ts`: call `waitWords` directly on a `ReviewEmpty` whose `said` begins *"the review action threw: "*. That file already pins sentences, so put the three changed expectations in the PR body, as the ticket asks.

### Not to do
Don't use `refusingOn` (`packages/conductor/src/resolve-wait.ts:93-98`) at all: the ticket explains why. Don't change `wait.ts`'s options either: `Approve` stays at `:403` and `:405`.

### Checks
Everything here is unit-level: `pnpm typecheck` and `HOME=/nonexistent pnpm test`. Nothing depends on `pnpm test:integration`.
