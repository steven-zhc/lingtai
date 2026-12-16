# #1818 — the shape

## What it reuses, and where it goes

Everything this needs already exists in `seed-branch.ts`, and `seed run` (#1808) is the closest example to copy. Read `apps/cli/src/seed-run.ts:36-121` before starting. That code:
- opens a `SeedSession` through `SeedBranchParts.open` (`:80`);
- cuts a worktree with `cutWorktree` (`:90`);
- registers its removal as a finalizer through the `claimed` callback, *"so whatever interrupts the cut still removes it"* (`:65-77`).

`cutWorktree` is `seed-branch.ts:354-378`. It fetches the mirror, reads `refs/heads/${facts.target}` through `must` and sweeps abandoned worktrees (`reclaimPending`, `:331`). It then claims `${prefix}${stamp}` and runs `git worktree add --detach`. The mirror is never the person's checkout: *"Lingtai's mirror of the project is where every seed worktree is cut from: never the person's checkout"* (`seed-branch-live.ts:129`). `facts.target` is `branchOfRecipe(recipe)` (`seed-branch-live.ts:183`), so the landing-branch rule from the ticket comes for free.

**Do not add a second way to find the landing branch, cut from it or push to it.** `verify-init.ts` takes a `SeedBranchParts` the way `seedRun` does (a parameter, `liveSeedBranchParts` in `cli.ts`). Unit tests hand in the fake session `seed-branch.test.ts` already builds. `InitFacts.root` stops coming from `git rev-parse --show-toplevel` (`verify-init.ts:684`) and becomes the worktree path. That one change moves all of these onto the landing branch together:
- the survey (`:369`, `git ls-files` in `root`);
- both reader turns (`root: facts.root`, `:382`, `:461`);
- the environment tries (`cwd: resolve(facts.root, draft.workdir)`, `:409`);
- the seed try (`root: facts.root`, `:722`, `:735`).

A side effect: `verify init` no longer needs to be run from inside a checkout. Update the file's header comment (`:2-15`), which says *"run from a checkout"* and describes the old write order.

## The order, start to finish

1. `parts.refusal()`, as today (`:313`).
2. `branch.open(project)`. A string is a refusal: print it and exit 2.
3. **One `verify init` per project at a time.** `session.claim('verify-init')` takes a fixed id with no dot and no worktree behind it, held for the whole scope. If it answers `false`, refuse by name, for example *"another `verify init` for <project> is running — nothing was done"*, and exit 2.
   - The ticket asks for *"the second is refused by name"*. `cutWorktree`'s stamped id alone would never refuse anything, because two stamps never collide.
   - `verify init` beside `seed write` does not refuse. They never share a worktree, and the race that matters between them is the push to the landing branch, which the lease settles (step 9).
   - The bare id is never swept: `reclaimPending` only looks at names listed under `worktreesDir` (`seed-branch.ts:333-334`).
4. `session.checkedOut(facts.target)`. If not null, refuse with `seed merge`'s sentence (`seed-branch.ts:953`), ending in *"— nothing was written"*. This comes before any agent runs.
5. Cut with a new prefix `verify-init.` and a removal finalizer, copying `seed-run.ts:66-77` but always removing.
   - A missing landing branch fails inside `cutWorktree` at `cannot read ${facts.target}` (`seed-branch.ts:364`), which names the branch. Map it to exit 2 before any money is spent.
   - Add `verify-init.` to `SWEPT` (`seed-branch.ts:160`) so a `verify init` killed with SIGKILL leaves nothing permanent.
   - Fix the sweep's message, which only knows `run` and `write` (`:346`).
   - Print `worktree:` and `cut from <target> at <sha>`, as `seed-run.ts:109-110` does.
6. **Run `session.prepare` once, before the first draft turn.**
   - The ticket does not say this; it is my decision, and the reason is the trap the ticket's fix creates. A fresh worktree has no `node_modules`. A draft whose `setup` assumes dependencies are installed fails in it and burns all three `MAX_TRIES` on something that is not wrong with the draft.
   - `seed run` and `seed write` both get a ready worktree from the recipe's `steps.prepared` (`seed-branch.ts:121-125`, `seed-branch-live.ts:289-337`), and every ticket's worktree is prepared the same way. So a draft that reaches `ready` here is one that will reach it for a ticket.
   - A `prepare` failure: exit 2, *"the worktree could not be made ready: …; nothing was written"*. Nothing has been spent, and it does not count as a try.
   - `trySeed` goes through `verifySeed`, which calls `prepare` again when the parts carry it (`seed-branch.ts:122-123`). Do not hand it `prepare` a second time: `realInitParts.trySeed` builds its parts from `realSeedParts` (`verify-init.ts:738`), and that should stay as it is.
7. Survey, drafts, seed try, show and the two `confirm`s, unchanged (`:369-524`). Change the confirm question: it now has to ask about the recipe *and* the landing, for example *"Write verify.environments.<name> to <recipe> and land the files on <target>?"*. One yes covers both, which is the ticket's *"the yes is the approval"*.
8. **Everything that can refuse cheaply runs before the landing.**
   - `editedText` (`:527-535`) is pure and runs first.
   - Then the backup `create` (`:536-540`). The backup is not the recipe, and a refused backup (one already exists) has to stop the run with nothing landed.
9. **Land.**
   - Each file goes through `parts.create` at `join(worktree, …)`, with `wx` as today (`:747-752`). An `EEXIST` there means the file is on the landing branch, which is exactly the ticket's *"left alone and said"*.
   - Then `git add -f -- <the paths created>`, only those paths and never `-A`. This is the Watch-out: `.claude/` is ignored globally here.
     - `seed write` adds with `add -A` and gets away with it only because a seed is never ignored (`seed-branch.ts:611-645`). It runs `git clean -X` precisely to drop ignored files (`:621-623`). Do not copy that pattern here.
     - `-f` on an explicit path list stages exactly what Lingtai wrote, and the list is the `written` array (`:556`).
   - If nothing was created, there is nothing to commit and nothing to push. Say so and go on to the recipe write.
   - Otherwise, one commit with a one-line lower-case message stating what is now true, for example `verify: <name>'s example seed, the write-seed skill and the cases example`. Push it with `push origin HEAD:refs/heads/<target> --force-with-lease=refs/heads/<target>:<cut>` and `{ cwd: worktree, remote: true }`, the same form `seed merge` uses (`seed-branch.ts:1056`).
   - Use a plain commit on top of `cut`, never a merge: no `verify/<name>` branch exists, so there is nothing to merge.
   - Before the push, compare `remoteSha(session, target)` with `cut`, as `seed merge` does at `:1047-1055`. A mismatch gets the named sentence *"<target> moved … — nothing was pushed; run it again"*. `remoteSha` (`:286`) is module-private, so export it.
   - A refused push: exit 2, with the backup said to stay. The worktree is removed by the finalizer and the recipe is not written.
10. **Write the recipe.** `changeRecipe` as today (`:541-554`). On `stale` after a landing that succeeded, add one line: the files are on `<target>` and name no environment, so they are harmless, and the draft follows for copying.
11. Closing lines. Replace `:573` (*"commit them yourself"*) with:
    - where the files landed (`landed on <target> at <sha12>`);
    - one sentence saying the reader read the landing branch as pushed, not the checkout's uncommitted changes. This is the ticket's Edge on the reader.

Ctrl+C: today's `interrupted()` (`:364-367`) keeps its meaning. Before step 9 nothing is committed, and the worktree finalizer removes the worktree.

Ctrl+C *during* the push is the one gap. A push that git completed is on the branch whatever the abort says. `stamp`'s rule is that the log answers, and here there is no log to answer. So once the push has started, do not print *"nothing was written"*. Read `remoteSha` once more and say which of the two happened.

## `seed list` and `seed show`

Copy `seedRun`'s shape: a wrapper that opens a session, cuts a worktree with prefix `seed-run.` (already in `SWEPT`, already removed on exit), then calls `seedListing` / `seedShow` with `root: path` and `recipe: (p) => recipeOf(p, path)`. `recipeAndSeeds` already honours `options.root` (`verify-seed.ts:343`). Skip `prepare`: nothing is started. `--here` keeps today's path.

The trap is `--json`. `cutWorktree` and `reclaimPending` write `worktree: …` through `world.log`. That would land on stdout ahead of the JSON document, and `seed show --json` promises *"nothing on stderr"* for its error documents (`commands.ts:660`). Under `--json`:
- hand the cut a world that drops its lines;
- report a failed open or cut as an `error` document with code `seeds-unreadable` and the cut's message, so no new code is added to the list `commands.ts:660` names.

Update the help text at `commands.ts:650` (*"`seed list` and `seed show` still read the current checkout"*) and `:658` / `:660` (*"the seeds this checkout has"*), and add `--here` to both commands in `cli.ts` (around `:1740`).

## The ADR

Two sentences in ADR 0132 §13 become false:
- *"`lingtai seed list` prints the seeds the checkout has"* (`doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:381`);
- the `verify init` bullet (`:361-366`), which does not say where it writes, and will now need to.

This project's rule is *"a decision that changes is an edit to its topic's ADR, not a new file beside it"* (CLAUDE.md, `doc/decisions/` from 0100). So edit §13 in this change. Do not write a superseding file: only the archive is append-only. Use the same words as `seed write`'s bullet (*"Neither touches the person's checkout"*, `:379`).

## Tests (unit only)

`verify-init.test.ts` builds `InitParts` against `/repo/` (`:101`, `:160`). Add the branch parts as a fake session that records its `git` calls, in the style of `seed-branch.test.ts`. Pin these:
- the `add` is `-f` with exactly the created paths, and `SKILL_AT` is among them;
- on yes, the push carries `--force-with-lease=…:<cut>`, and nothing touches the checkout's root;
- the order is land, then `changeRecipe`: a refused push means `changeRecipe` is never called, and `stale` after a landing says the files are on the branch;
- on no or Ctrl+C there is no `commit`, no `push` and no `changeRecipe`, and the worktree finalizer ran;
- a missing target, a target checked out elsewhere, and `claim('verify-init')` answering `false` each exit 2 with zero agent calls;
- `prepare` runs once and before the first agent turn, and a `prepare` failure spends nothing;
- `seed list` without `--here` reads the cut path, `--here` reads `root`, and under `--json` stdout is the document alone.

The first two *Done when* boxes (a real `lingtai-base`, a real `seed write` that finds the skill) are claims about git itself. Only the integration half or a person on LocalLibrary can check them, and that half cannot run inside a pass. The unit-level claims that stand in for them are the recorded `add -f <paths>` and `push HEAD:refs/heads/<target>` with the lease, asserted on the fake session.
