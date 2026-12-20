The run-entry fields go with the matching `run:` text, not with the slot. In `mergeRunActions` (`packages/setup/src/setup-build-actions.ts:132-147`), work out which `run:` slots each entry fills separately from which `original` entry it takes its fields from:

1. **Find the slots.** Collect the indices in `original` that hold a `run:` entry. Non-`run:` actions keep their indices.
2. **Match each wanted entry.** Match each `wanted[k]`, by `run` text, against the first `run:` entry in `original` that no earlier wanted entry has taken. This is today's `remaining.findIndex`/`splice` turned around: walk `wanted` and consume from `original`. Two identical runs therefore pair up in order.
3. **Fill the slots.** Slot `k` gets `{ ...matched, run: wanted[k].run }` when there is a match, otherwise `wanted[k]` with nothing added. Keep using the matched entry's `name`, as `:141` does today. `keptNames` (`:99-115`) already makes it equal `wanted[k].name`.
4. **Extra or leftover entries.** Wanted entries beyond the number of slots go right after the last slot, or at the end if the step had none. Slots left over are dropped.

For the ticket's case (`original [test{timeout}]`, typed `[collectstatic, test]`), slot 0 gets a bare `collectstatic`. The kept `test` entry, still carrying its `timeout:`, goes right after it. If the code takes the fields from whatever sat in slot 0, the `timeout:` goes to `collectstatic`, and the first test in Done-when should catch that.

Rewrite the doc comment at `:122-131` to match. Today it says *"every other action keeps its position"* and *"matched … not by where either sits in its list"*. Both still hold, but it should also say that the output order is now `wanted`'s.

Nothing in the callers needs to change. `checkChanges` (`packages/setup/src/project-list.ts:574-580`) and the trial's `sameBuild` (`apps/cli/src/setup-build.ts:564-568`) already compare by position. So a reorder alone is already "not same" and gets written; today the merge just undoes it. The install callers (`project-list.ts:571`, `setup-build.ts:561`) pass at most one wanted entry, so for them the new order is the same as the old.

**The test to replace** is `apps/cli/unit/setup-build.test.ts:525-532`. It checks that two different long commands get `-2` only because they are cut to the same name. Once nothing is cut, those two commands keep different whole names. The `-2` assertion therefore needs two identical long commands, and the test should also assert the name of a different long command is the whole command.

None of this needs `pnpm test:integration`. All three Done-when claims are checks on the pure helpers, in `unit/`.
