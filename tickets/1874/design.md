**Where it goes.** Everything is in `apps/cli/src/verify-init.ts`: the prompt line at `:221`, and `realInitParts.trySeed` at `:899-937`. The command body (`:530-567`) and the write phase (`:618-645`) keep their shape. Only the directory the try stages into changes, plus what happens to that directory afterwards.

**The cwd follows from one field.** `verifySeed` reads the seeds from `readSeeds(resolve(root, facts.seeds))` (`apps/cli/src/verify-seed.ts:351` and `:481`). `seed-loop.ts:401` then runs each seed at `cwd: seed.dir`. Today `trySeed` puts the mkdtemp path into `seeds: dir` (`verify-init.ts:915`). Instead, hand it `seeds: facts.seeds` with `root: facts.root`, which is the init worktree (`:433-434`, *"The worktree cut from the landing branch: everything is read and written there"*, `:77`). `seed.dir` then becomes `<worktree>/<seeds>/<name>`. That is the same resolution `seed run` uses against its own worktree (`seed-run.ts:114-116`). Stage the files there with the existing `stageOf(join(facts.root, facts.seeds), seed.name, seed.files)` (`:856`). Delete the `mkdtemp`/`tmpdir` imports if nothing else uses them. One side effect: `readSeeds` now also sees the seeds already on the branch. A drafted seed whose SEED.md names an existing parent resolves its chain, as it would in `seed run`, so that is an improvement.

**The decision the ticket leaves open: remove the staged directory after the try, and refuse to stage over an existing one.** This is what the Watch out row is about, and the trap is in the write phase:

- `put` writes through `parts.create`, which uses `flag: 'wx'` and answers `false` on `EEXIST` (`:637`, `:944-948`). Any file that already exists goes into `left` and is logged as *"left alone, it exists on `<target>`"* (`:645`).
- Only `written` is given to `git add -f` (`:681`): *"Only the paths Lingtai wrote … Never `-A`"*.

So if the staged directory is still there at write time, the seed that did not take never gets its note. Its files are reported as already on the branch, which is false, and none of them are committed. The seed is quietly not landed, which is exactly the failure the Watch out row forbids. The rule:

1. **Stage in an `Effect.acquireRelease` whose release does `rm -rf <worktree>/<seeds>/<name>`**, scoped to the try just as the tmp dir is now. By the time the write phase runs, the directory is gone. The write phase then creates the files exclusively, with `withNote` applied when the code is not 0, and they land in `written` and get committed. What lands is always the write phase's version, never the staged copy. The removal also clears anything the seed's own commands left in its directory (`__pycache__`, an output file). Anything they write elsewhere in the worktree, such as `cd ../../.. && manage.py …` creating files at the root, is already kept out of the commit by the by-path `git add`. The worktree itself is removed or reused as today (`:418-425`).
2. **If `<worktree>/<seeds>/<name>` already exists before staging** (a seed by that name is on the branch), do not stage and do not overwrite. Staging would clobber the branch's copy in the worktree, and the release would then delete it. Return code 2 from the try without running it, so the line reads *"could not be tried"* (`:567`). At write time `put` leaves the existing files alone and says so, as `0132 §13` requires: *"a file already on the branch is left alone and said"*. Check with `stat` or `access` before the acquire, so the release never runs on a directory this try did not create.
3. If `<seeds>` does not exist yet (a project's first init), `stageOf`'s `mkdir -p` creates it. The release removes only `<name>`. An empty `<seeds>` left behind is invisible to git and harmless.

A Ctrl+C during the try runs the release through the scope. The extra controller (`:908-913`) is unchanged.

**The prompt (`:221`).** Delete the sentence. In its place, say that the seed runs with its own directory, `${seedsDir}/<name>/` in a checkout of the project, as the cwd, and that the application's root is the checkout's root. That makes a relative `cd` to the root legitimate. Keep the line before it (`:220`), which already names `${seedsDir}/<name>/`. Do not hard-code a depth like `../../..`: `seedsDir` is the recipe's, so the agent works out the depth from the path it is given. The ticket's edge *"a recipe whose seeds directory is not `e2e/seeds`"* is covered because `seedsAt = facts.seeds` (`:537`) already feeds both the prompt and, now, the staging.

**The unit test.** The real `trySeed` writes to disk, and under 0060 §1 that makes it integration. Splitting along the existing seams gives a unit test:

- Make the staging an argument: a small `{ exists, stage, unstage }` record, or a function that takes one.
- Run `verifySeed` with `SeedParts.seedFiles` (the injectable `SeedFiles` service, `verify-seed.ts:352`) and a fake `shell`.
- Assert that the `cwd` the fake shell receives for `taken-if` is `join(root, 'e2e/seeds', name)`.
- Assert that `unstage` ran after the try, including when the try fails.
- Assert that an existing directory means no `stage` and code 2.

In `apps/cli/unit/verify-init.test.ts`, add `expect(seedPrompt(...)).not.toContain('outside the repository')`. Also add one command-level case with the fake `trySeed` returning 1, checking that the noted SEED.md is created and committed (in `written`, not `left`). The fakes at `:241` and `:259+` already make that possible. The Django `manage.py shell` case itself needs a real environment, so neither `pnpm test` nor `pnpm test:integration` can check it before the merge. The unit cwd assertion stands in for it.

**ADRs.** `0132 §13` (`doc/decisions/0132-…md:406-421`) says nothing about where the try runs, so nothing contradicts it. Its "nothing is written to the person's checkout" still holds, because the staging is in Lingtai's own worktree. No ADR edit is needed.
