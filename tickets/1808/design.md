# #1808 — the shape of the change

## Where it goes

Add a new wrapper in `apps/cli/src` (call it `seed-run.ts`) that sits between the `seedRun` runner (`cli.ts:669-673`) and `verifySeed`. `verifySeed` already takes a root: *"The checkout the seeds and the environment's `workdir` come from, in place of the recipe's `git rev-parse`"* (`verify-seed.ts:64`). Without `--here`, the wrapper does this:

1. Open a session with `SeedBranchParts.open` (the live one is `openSession`, `seed-branch-live.ts:110`). That gives the mirror, `fetch`, `git`, `claim`, `list` and `remove`. The session's `agent` and `skill` go unused.
2. Cut the worktree with the steps `seedNew` uses today (`seed-branch.ts:362-379`). **Move that block into an exported helper in `seed-branch.ts` and have `seedNew` call it too.** Don't copy it. The helper takes the id prefix as a parameter.
3. Call `verifySeed({...options, root: path}, world, {...parts, recipe: (p) => recipeOf(p, path), prepare})`. The `recipeOf(p, path)` part follows `tryIn` (`seed-branch-live.ts:315`) and matters. `recipeOf` otherwise runs `git rev-parse --show-toplevel` in the current directory (`verify.ts:175-178`), which fails outside a checkout even though `root` is overridden.
4. Register the worktree's removal as a finalizer **after** the claim (`removeWorktree`, `seed-branch.ts:241`). Finalizers run last-in-first-out, so this gives two orderings for free:
   - `verifySeed`'s own scope closes first. The environment stops, `clean` runs, and Next releases `.next/dev/lock` before the directory goes.
   - The worktree is removed before its claim is released. This is the "claim before it removes" ordering from `2c39add83`.

   If the removal fails, print it with `✗`. It doesn't change the exit code.

With `--here`, nothing is opened and `root` is `undefined`, which is today's path exactly. The Done-when test for `--here` asserts that `open` is never called.

Print the checkout the run used. For a worktree, print `worktree: <path>` and `cut from <target> at <sha12>`, as `seed write` does (`seed-branch.ts:386-387`). With `--here`, print `checkout: <root> (--here)`.

## Making the worktree ready: the recipe's `prepared:` run actions, not a hard-coded install

`seed run` is a command for any project, so `pnpm install` is the wrong thing to hard-code. Run the project's own `steps.prepared` actions that have a `run:`, in order, in the worktree root, each with its own `timeout`. That is what a ticket's worktree gets, and the example recipe declares exactly that (`doc/examples/lingtai-recipe.yml:50-55`, *"A fresh worktree has no node_modules."*).

- Read them in `openSession`, where the recipe is already resolved (`seed-branch-live.ts:117`). The filter is the one `resolvedRunActions` uses (`packages/setup/src/setup-build-actions.ts:44-47`), but keep `timeout`, which that function drops.
- Run them with `commandEffect` (`packages/actions/src/command.ts:252`), the spawner the prepare stage shares with `run:` actions (`process-action.ts:9-12`). `apps/cli` already depends on `@lingtai/actions` (`apps/cli/package.json:16`).
- Skip any action at `prepared:` that is not a `run:`. If there are no run actions, do nothing.

**Where the install runs is the decision the ticket leaves open:** after the seed is chosen, not when the worktree is cut. `verifySeed` chooses a seed before it starts anything (*"Chosen before anything is started: none fitting starts nothing"*, `verify-seed.ts:434`). An install placed before that would cost minutes on a sentence no seed fits.

So add an optional `prepare?: (root: string, signal: AbortSignal) => Effect<void, EnvironmentFailed>` to `SeedParts`, and run it right before `parts.startEnvironment` (`verify-seed.ts:522`). Its failure goes through the existing start-failure path (`verify-seed.ts:538-546`):

- It prints `environment failure: install — …` with the tail and `environment.log`.
- It exits 2, or 130 when `interrupted`.

That gives the ticket's *"an environment failure naming the install"* without a new printer. `seed write`'s try never passes `prepare`. Whether its fresh `seed-pending.*` worktree has the same gap is not this ticket.

## Worktree ids, the sweep, and `--keep`

Use the prefix `seed-run.<stamp>`. The comment at `seed-branch.ts:145-146` says the dot is what keeps the namespaces apart. Generalise `reclaimPending` (`seed-branch.ts:310`) to sweep a list of prefixes, `seed-pending.` and `seed-run.`, and call it from both commands. A worktree left by a killed `seed run` is then removed by the next `seed run` or `seed write`. A live one is held by its claim (`seed-branch.ts:106-111`), which also covers two concurrent runs.

**`--keep` gets its own prefix, `seed-run-kept.<stamp>`, which the sweep never touches.** Its claim is released when the command ends, so under `seed-run.` it would be indistinguishable from a worktree a killed process left and would be removed by the next `seed run`. `--keep` is known before the cut, so choose the id at that point. Moving the worktree afterwards would carry `node_modules` along.

What `--keep` actually means today: *"Keep the environment's `{run:dir}` instead of removing it at stop"* (`verify-seed.ts:60`, `environment.ts:520`). Ctrl+C still stops the processes. The ticket's "leaves the environment up" refers to the `{run:dir}`. Keep the worktree under the same condition the `{run:dir}` is kept: `--keep` was given and `startEnvironment` was reached.

- A `--keep` run that refuses before the start (no seed fits, the install fails) removes its worktree as usual.
- When it is kept, print `kept worktree: <path> — remove it with git worktree remove <path>` beside the existing `kept <dir>` note.

**`lingtai clean` must learn the new prefixes.** `isSeedWorktree` is `/^seed(-merge|-pending)?\./` (`clean.ts:89`), and clean *"does not read"* a seed command's claim (`clean.ts:85`). Without the change it would treat a live `seed-run.*` worktree as an orphan. Extend the pattern and give these two kinds their own reason string: `SEED_WORKTREE` says *"lingtai seed drop removes it"* (`clean.ts:88`), which is false for them. The existing case to extend is `clean.test.ts:135`.

## Failures

- **Fetch fails, or the target is unreadable:** the helper's `Effect.result` (`seed-branch.ts:379-383`) prints `✗ the seed worktree could not be made: <git>`, exits 2, and starts nothing. A failed `worktree add` registers nothing, but run `git worktree prune` anyway.
- **`--here` fails at `start`:** keep today's error, plus one line on the start-failure path saying it ran in `<root>` with `--here`, and that without the flag `seed run` uses a worktree of its own.

## The flag and the help

- `cli.ts:1710-1732`: add `here: Flag.Boolean('here')` and pass it in `VerifySeedOptions`.
- `commands.ts:649-650`: add `[--here]` to the usage line, with a sentence saying the seeds are read from the base as pushed, not from the checkout.
- `seed list` and `seed show` still read the current checkout (`verify-seed.ts:300`), so they can disagree with `seed run`. Say so in the help. Changing them is not this ticket.

## Tests (unit only, on fakes)

Put the wrapper's tests beside `apps/cli/unit/seed-branch.test.ts`, with a fake `SeedSession` that records its `git` calls, and a `verifySeed` stand-in or the `SeedParts` fakes from `verify-seed.test.ts`. Assert:

- `worktree add --detach <worktreeOf("seed-run.…")> <cut>`
- `startEnvironment`'s `cwd` and `root` are under that path. This is the unit-level stand-in for the "board running" Done-when, which only the operator can check by running it.
- `prepare` is called after the chooser and before `startEnvironment`, and not at all when no seed fits.
- `remove` plus `worktree prune` happen on exits 0, 1, 2 and 130 (abort through `session.abort`), and on an install failure.
- With `--keep`: the `seed-run-kept.` id, no remove, and the printed path.
- With `--here`: `open` is not called and `root` is `undefined`.
- The sweep removes an unclaimed `seed-run.*` and leaves `seed-run-kept.*` alone.

Also: `seed-branch-cli.test.ts:40` for `--here` reaching `seedRun`, and `help.test.ts:281` for the usage line.

Nothing here needs `pnpm test:integration`. The first Done-when, a real `next dev` clashing, is checked by the operator running the command, not by the suite.

## ADRs

0132 §13 (`doc/decisions/0132-…md:321-325`) says what `seed run` does, not which checkout it runs in. Nothing here contradicts it, so no ADR file is needed. Don't touch `verify-action.ts`.
