# #1701 — the shape

## Where it goes

No call site changes. All three `withScriptCheck(…, yield* acceptanceScriptCheck(ref, since))` sites stay as they are: the first run at `conduct.ts:5605` and `:5681`, and the fix round at `:6043`. The work goes into three places under them:

1. **`attemptVerifyOf`** (`conduct.ts:2525-2546`) returns `{ cases, seeds }` instead of `{ cases }`. `seeds` is `parsed.data.seeds ?? DEFAULT_SEEDS` (`verify-block.ts` / `DEFAULT_SEEDS = 'e2e/seeds'` at `:22`), taken from the same `RecordedVerifyBlock.safeParse(rest)` that already runs at `:2545`.
   - `rest` keeps `seeds`. `casesPathOfRecorded` removes only `scripts` and each environment's `seed` (`verify-block.ts:213-215`).
   - `blockOf` already refuses an escaping `seeds` (`:185-190`). So a recorded block whose `seeds` escapes is already `'unreadable'`, and the existing branch fails closed on it.
   - When `recorded === undefined`, the event did not record its recipe. The code already falls back to today's `recipe.verify` for the cases path (`:2531`), and seeds falls back the same way.
   - `seeds` is a directory, not a template. Do not pass it through `thePathForThisTicket`.
2. **`acceptanceScriptCheck`** (`:2571-2581`) passes `verify.seeds` to `scriptCheckOf` beside `where.path`. It still makes one `git` call and reads one list.
3. **`implement-outcome.ts`**:
   - `scriptCheckOf(casesPath, seedsDir, lines)` checks each line against both paths.
   - `ScriptCheck` (`:250-253`) gains a variant, `{ _tag: 'SeedTouched'; path }`, where `path` is the changed file, not the directory.
   - `withScriptCheck` (`:305-317`) adds a case that returns the ticket's sentence word for word.
   - If both a cases file and a seed changed, the cases verdict wins. The redo needs one sentence to act on, and that one was there first.

## Decisions the ticket leaves to the code

- **"Under" is decided after `normalPath`, never with a raw `startsWith`.** `normalPath` (`implement-outcome.ts:255-259`) splits on `/` and drops empty and `.` segments. So once both sides are normalised, a path is under the directory when `p === dir || p.startsWith(dir + '/')`.
  - The `+ '/'` is what rejects `e2e/seeds-old/x` and `e2e/seedsx`.
  - `p === dir` covers the directory being replaced by a file.
  - Run `unquoteGitPath` and the trailing-`\r\n` strip on each line first, as `:295` already does.
- **Renames need no parsing.** `changedFilesArgs` passes `--no-renames` (`conduct.ts:454-459`), so a rename is listed as two lines: the deleted old path and the added new path. A rename into or out of the directory therefore puts a path under it in the list. Do not change these args: the cases check relies on them too (`implement-outcome.ts:292`, *"`--no-renames` names a renamed script as its own path"*).
- **No `verify:` block means no seed check.** `attemptVerifyOf` returns `null` for an attempt with no block, and `acceptanceScriptCheck` then returns `Untouched` with no `git` call (`:2574`). Keep that: such an attempt has no acceptance step, so there is no exam to protect. The `e2e/seeds` default applies only to a block that has no `seeds` key, which is what the ticket's *"started before `verify.seeds` existed"* describes.
- **The fix round's range stays as it is.** The fix round measures from `roundStart` (`:6038`, *"measured from the round's first start"*), not from `startedAt`. The ticket's *"`startedAt..head`, as today"* describes the first run. Keep each site's `since` unchanged.
- **The `Unreadable` sentence becomes** *"…so the acceptance cases and seeds were not checked"* (`implement-outcome.ts:315`). Update any test that pins the old wording.
- **`seeds: "."` is not special-cased.** `whyThePathEscapes` does not refuse `.` (`path-rules.ts:27-43`), and it normalises to `''`, which puts every path under it. So every implement fails, and each failure names the path it refused. Refusing `.` when the recipe resolves is the recipe's concern, not this ticket's.

## Tests

- **`packages/domain/unit/implement-outcome-script.test.ts`**, beside the cases tests that are already there:
  - added, changed and deleted files under `e2e/seeds`;
  - the two sides of a rename, each as its own line;
  - a quoted non-ASCII seed path;
  - `./e2e/seeds/a/b`;
  - the near-misses `e2e/seeds-old/x` and `e2e/seedsx`, which must stay `Untouched`;
  - cases and seed both touched, where cases wins.
- **`packages/conductor/unit/conduct-the-acceptance-script-is-not-the-implementers.test.ts`**: extend this file, or add a sibling in the same shape. Its `WITH_BLOCK` (`:24`) and `firstImplement` (`:26`) feed `changed` lines through the fake tree (`test/one-attempt.ts:818`). Add:
  - a first-run seed edit that ends `AgentFailed` with the ticket's message;
  - the same in a fix round;
  - a recipe whose `verify.seeds` is edited after the attempt's `StepsResolved`, where the old directory is still the one refused. Copy how the existing cases test moves the recipe mid-attempt.

All of this runs in `pnpm test`, and none of it needs the integration half.
