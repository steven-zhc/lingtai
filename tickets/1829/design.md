# #1829: the shape of the change

## Where it goes

Write a `verifyRunInWorktree` in a new `apps/cli/src/verify-run.ts`, beside `seed-run.ts`. It follows the shape of `seedRun` (`seed-run.ts:28-127`). The `verify` runner calls it at `cli.ts:669-673`, with `liveSeedBranchParts` loaded the way the `seedRun` runner loads it (`cli.ts:677`). The `--here` flag goes on the `verify run` command next to `--keep`, at `cli.ts:1641-1654`, using the same `Flag.Boolean('here')` that `seed` uses (`cli.ts:1738`). `VerifyOptions` (`verify.ts:43`) gets a `here: boolean` field.

`verifyRun` (`verify.ts:332`) stays the single engine for both paths. It needs three new inputs: the root to start in, the cases path to read, and the checkout's steps path to write back to. With these, the worktree path calls it with the worktree, and `--here` and `--base` call it with today's values. `environmentFromRecipe` (`verify.ts:209`) takes the root as a parameter and passes it to `recipeOf(project, at)`, which already accepts one (`verify.ts:181`, `at ?? git rev-parse --show-toplevel` at `:190-195`).

## Decisions the ticket leaves open

**1. Where the translation is written back: the checkout, not the worktree.**
`verify run` writes new translations to `cases.steps.json` next to the cases file (`translation.ts:15-21`). The comment on that code says *"written back: the next run reads it. Entries are added and never pruned; the file is a person's"* (`verify.ts:479-480`). If the cases file is read from the worktree, today's code writes the steps there too, and the worktree's removal deletes them. Every run would then pay for the translation again, with nothing reporting it.

So:
- Write back to `stepsPathOf(<checkout root>/<rel>)`.
- Read the entries from that same checkout file. If it is absent (ENOENT), read the worktree's copy instead.
- Keep the lock, the rename and the merge exactly as they are (`verify.ts:495-535`). `settleWriteBack` already merges against the file's current contents, so a checkout copy that differs from the base's is just another save to merge over.
- If the write fails, keep today's `cannot write …` and `writeFailed` (`verify.ts:536-540`).

**2. `prepare` runs once per command, not once per start.**
`between` restarts the environment by calling `open` again (`verify.ts:303-305`), and `open` calls the port. So `prepare` cannot go inside the port unguarded, or every restart between cases would reinstall. Put it in the port behind a "prepared" flag in the closure, so that:
- it runs once, before the first `startEnvironment`;
- a failure (`EnvironmentFailed`, `step: 'install'`, built at `seed-branch-live.ts:293-294`) goes through the same output as a start failure in `enterEnvironment` (`verify.ts:286-292`);
- its lines go to `environment.log`.

This matches what `verifySeed` does (`verify-seed.ts:630-634`: *"The checkout made ready first … its failure is a start failure, said the same way"*).

**3. Signals move to the top of the command.**
Today `verifyRun` installs its SIGINT, SIGTERM and SIGHUP listener only after reading the cases file (`verify.ts:403-418`). On the worktree path, install it first. Then register the finalizer through `cutWorktree`'s `claimed` callback (`seed-branch.ts:362-379`), and race the cut against the abort, as `seed-run.ts:41-64` and `:103` do. Pass the same `AbortController` into `verifyRun` so there is one listener, not two. For `--here` and `--base`, leave the installation where it is.

**4. A namespace of the command's own.**
- Add `VERIFY_RUN = 'verify-run.'` to `SWEPT` (`seed-branch.ts:162`). Then the next `seed write`, `seed run`, `verify init` or `verify run` removes a worktree left by a SIGKILL, and `reclaimPending`'s `by` label (`seed-branch.ts:348`) should name it.
- Add `verify-run-kept.` for `--keep`, which nothing sweeps, as with `RUN_KEPT` (`seed-branch.ts:156`).
- Each command claims its own stamped id (`seed-branch.ts:374-377`), so two runs at once never share a path.

**5. Order after the cut, all before anything starts.**
1. Get the repository root of the checkout. This is an injected part, so tests don't run git.
2. Compute `rel = relative(root, resolve(cwd, cases))`. Refuse a `rel` that starts with `..` or is absolute, naming the path.
3. Cut the worktree.
4. Read `<worktree>/<rel>`. If that is ENOENT, refuse with the path and the sentence that `--here` runs the checkout as it stands.
5. Parse the cases.
6. Prepare and start.

Steps 1 and 2 happen before the cut, so a path outside the repository costs nothing. Refusal at step 4 happens after the cut, so the finalizer removes the worktree.

**6. Names the person sees stay theirs.**
Pass `options.cases`, as the person typed it, to `fsResultWriter` (`verify.ts:556`) and to every `${options.cases}:${line}` message (`verify.ts:375`, `:541`). The worktree path appears only in the `worktree:` and `cut from` lines, as in `seed-run.ts:112-113`.

**7. `--keep`.**
`--keep` keeps both `{run:dir}` and the worktree, but only once the environment was reached, as in `seed-run.ts:66-74`. A refusal before that point still removes the worktree.

**8. Option refusals.**
`--here` without `--env` is refused next to the check at `verify.ts:352`, which reads *"--project and --keep are for --env"*.

## Help

At `commands.ts:628-631`, add `[--here]` to the `--env` usage line. Add a sentence based on `seed run`'s (`commands.ts:647`):
- the run uses a worktree of its own, cut from the project's base branch as pushed;
- the worktree is made ready with `steps.prepared`;
- it is removed at the end, and `--keep` leaves it and prints its path;
- the cases file is read from there and must be on the base;
- `cases.steps.json` is written back to the checkout;
- `--here` runs in the current checkout.

The *"A SIGKILL of this command cannot be covered"* sentence (`:630`) now covers the worktree as well; say that the next cut sweeps it.

## Tests: what checks this and what doesn't

Write unit tests with fake `SeedBranchParts` and a fake environment port, in the style of `unit/seed-run.test.ts:168`:
- the call order signals → finalizer → cut, and that the removal runs when the abort lands during the cut;
- `--here` passes straight through, and `--here` with `--base` is refused;
- a `rel` outside the repository is refused before `open` is called;
- a missing worktree file is refused after the cut, the removal still runs, and the message contains `--here`;
- `prepare` is called once when there are two cases and the first is followed by a restart;
- the steps write-back targets the checkout path.

Today's `unit/verify-env.test.ts:52-71` calls must keep passing on the `--base` path.

The `Done when` items that need a real board and a real Ctrl+C are by hand. No integration test stands in for them, and none should be added. The unit claim that stands in is the order test above. All new IO is `Effect.gen` or `Effect.tryPromise`, with no new `async` and no `Effect.run*`, so the ratchet baseline does not move.

No accepted ADR is contradicted: 0132 §2 keeps the steps file next to the cases in the person's tree, and decision 1 keeps it there.
