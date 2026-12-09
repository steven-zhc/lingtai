Most of this ticket is mechanical. These notes cover the five places where the worktree differs from what the ticket says.

**1. Line numbers have moved, and `scratchpad/ids.py` is not in this worktree.** Today `RunView` is at `apps/board/src/lib/task.ts:269` (not `:261`), `presentRun` at `:1098`, `presentRunEvents` at `:1156`, and `StatusRun` at `apps/cli/src/status.ts:228`. Since `scratchpad/ids.py` does not exist, use this grep as the stand-in for finding exported names:

    grep -rnoE "export (async )?(function|const|type|interface|class) [A-Za-z_]*(Run|Pass|run|pass)[A-Za-z_]*" apps --include='*.ts' --include='*.tsx'

Running it over the app sources (not `unit/` or `integration/`) finds the ticket's 13 names plus the ones handled in points 2 and 3.

**2. One rename beyond the ticket's list: `forgetRunRecipes` → `forgetAttemptRecipes`** (`apps/board/src/lib/recipe.ts:255`, *"Only for tests, which must not inherit another test's answer"*). It clears the cache that holds `RunRecipe`s, and its name is built from that type. Left alone, it would sit beside `AttemptRecipe` under the old word. It is test-only, so renaming it costs nothing. Put it in the same scripted `sed`.

**3. Names that stay, to list in the hand commit's body:**
- **Kept, because they name a `runId`:**
  - `heldRunOf` (`task.ts:1570`): *"The run whose wait the ticket is stopped at now"*. It returns `life.runId`.
  - `heldRun` (`apps/board/src/app/run-log.tsx:320`): it chooses which run log stays open.
- **Kept, because they are the run log:** `RunLog` (`run-log.tsx:256`).
- **Kept, because they are the generic verb:** `RunNow`, `runNow`, `runNowCaption`, `runSplit`, `isSplitRunning`.
- **Unclassed (attempt-shaped but not on the ticket's list):** list these with their `file:line` and do not rename them here.
  - The board's `RunOutcome` (`task.ts:236`), whose field is `state: AttemptState`. Renaming it to `AttemptOutcome` would give the board a second type with the same name as the conductor's (`packages/conductor/src/attempts.ts:72`).
  - `RunDiff` (`apps/board/src/app/evidence.tsx:141`, *"One attempt's diff"*).
  
  The Done-when list is what review holds this ticket to.

**4. A third test file is renamed: `apps/board/unit/run-recipe.test.tsx` → `attempt-recipe.test.tsx`.** It is named for `RunRecipe`/`recipeOfRun` (`:19-20`), so it falls under the ticket's *"test files named for … an attempt's run"*. Its `describe` titles do not change (`:118`, `:229`, `:432`). Two current references to its path change in the scripted commit, because a moved path is part of the rename:
- `packages/recipe/unit/plugin.test.ts:326`
- `doc/design/the-pipeline.md:372`

The three renamed test files are:
- `present-run.test.ts` → `present-attempt.test.ts`
- `what-a-pass-shows-today.test.tsx` → `what-an-attempt-shows-today.test.tsx`
- `run-recipe.test.tsx` → `attempt-recipe.test.tsx`

Use `git mv` so that history follows them.

**5. Scope of the `sed`.** Run it over `apps packages scripts`. That reaches two comments outside `apps` that name the live function, and they should follow it:
- `packages/daemon/src/lock.ts:9` (`conductorPass`)
- `packages/domain/src/events.ts:2022` (`PassOutcome.refused`)

Do **not** run it over `doc/design/NNN.md` or `doc/design/one-reduce-per-stream.zh.html`. Those are notes written about past tickets and are left as they were written, like the ADR file names. `tickets/848/design.md:43` citing `present-run.test.ts` stays.

Two things the word-boundary `sed` leaves alone by construction:
- `status --json`'s `run:` key. `StatusRun` is the only word that matches.
- `daemon.ts:600`'s local `outcome`.

No `.snap`, `.json` or `.py` file contains any of these names, so no snapshot or hash should move. If one does, a value was renamed.

**Checks.** Everything here is unit-level (0060 §1). Run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test`. Nothing depends on `pnpm test:integration`. `apps/cli/integration/conduct.test.ts` imports `conductorPass`, but `tsc` covers it, so `pnpm typecheck` is the check that stands in for running that file.
