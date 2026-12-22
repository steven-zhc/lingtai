**Design note for #1889: the `checkout:` line under `seed run --here`**

**Where it goes:** the fix stays in `seedRun`'s `--here` branch (`apps/cli/src/seed-run.ts:35-37`). Do not put it in `verifySeed`. The ticket offers *"move the line into `verifySeed`"*, but three callers share `verifySeed`:

- `seed-run.ts:37`: `--here`.
- `seed-run.ts:114`: the worktree run, which calls `verifySeed({ ...options, root: path }, …)`.
- `seed-branch-live.ts:300`: `seed write`'s run.

A log line inside `verifySeed` would print `(--here)` on all three. Making it conditional on `options.here` would put a CLI-flag branch into the shared function only to serve one caller.

**How:** in the `--here` branch, wrap `seedParts.recipe` before passing `seedParts` to `verifySeed`. The wrapper is the same function with a tap. When the recipe resolves to facts (not a string), it logs `checkout: ${options.root ?? facts.root} (--here)` and returns the facts unchanged. That expression is the same one `verifySeed` uses to choose the directory it reads (`verify-seed.ts:479`: `const root = options.root ?? facts.root`; the ticket cites `:352`, which is the same expression in `recipeAndSeeds`, used by `seed list`/`seed show`).

**Why the tap and not a second resolution:**

- Calling `recipeOf` or `git rev-parse` again in `seedRun` (the ticket's second option) would resolve the project and the recipe twice (`verify.ts:265-277`).
- It would also leave two copies of "which root" that could drift apart, which is the bug this ticket is fixing.
- The tap prints the value `verifySeed` actually receives, from a single call.

**Edges:**

- **The recipe resolves to a string (e.g. outside a checkout):** the tap prints nothing. `verifySeed` then prints the refusal (`verify-seed.ts:469-471`).
- **`recipe` fails as an Effect:** nothing is printed, because the tap only runs on success.
- **`chooseEnvironment` refuses** (no `--env` and two environments, `verify-seed.ts:473-477`): the line prints first, then the refusal. The ticket accepts *printed after the failure is known*. The line still names the checkout whose recipe was just read and that seeds would have been read from, so it never names a directory the run did not use. Do not add a hook inside `verifySeed` to print after `:479` just to avoid this.
- **`options.root` given (tests):** it wins, as it does in `verifySeed`.

**Unchanged:** the non-`--here` path, `verifySeed`, `seedParts`'s type, and the file's header comment (`seed-run.ts:5`, *"`--here` runs in the current checkout, as before"*). Remove `process.cwd()` from `seed-run.ts` completely.

**Test:** add it in `apps/cli/unit/seed-run.test.ts` beside the existing `--here` case (`:280-302`). That case already uses a fake `recipe` returning `root: '/here'` and passes no `options.root`, so it shows the pattern. Make the fake root a path that cannot be `process.cwd()` (e.g. `'/caller-checkout'`). Assert:

- a line exactly equal to `checkout: /caller-checkout (--here)` appears;
- no line contains `process.cwd()`;
- with a `recipe` returning a string, no `checkout:` line appears.

The `:301` assertion (`includes('(--here)')`) stays as it is. All of this is unit-level; nothing here needs `pnpm test:integration`.
