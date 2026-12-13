## Design note — #1748: seeds get their own top-level `seed` command

Most of this is a move-and-rename that the ticket already describes. This note covers three things the ticket does not settle, plus where each piece goes.

### 1. `seed list` is its own function, not a mode of `verifySeed`

`verifySeed` refuses on the environment before it reads any seed. It reads the recipe (`apps/cli/src/verify-seed.ts:266`), then calls `chooseEnvironment` (`:271`), which returns *"…has more than one environment under verify.environments — say which with --env"* or *"…has no environment…"* (`:173`–`:175`). Only after that does it reach `readSeeds` (`:280`). If `seed list` went through that path, it would fail on any recipe with zero environments, or with two environments and no `--env`. Listing seeds has nothing to do with environments.

So add a new export in `verify-seed.ts`, for example `seedListing(options: { project: string | null }, world: SeedWorld = liveWorld, parts: Pick<SeedParts, 'recipe' | 'seedFiles'> = realSeedParts)`. It does three things:

- Calls `parts.recipe(options.project)`. A string result goes to `world.err` and returns 2.
- Runs the same `readSeeds(resolve(root, facts.seeds))` with `Effect.provideService(SeedFiles, parts.seedFiles ?? diskSeedFiles)` and `Effect.result`, copied from `:280`–`:286`. That includes the message *"the seeds under … could not be read"* and return 2.
- Otherwise prints `seedList(seeds, refused)` through `world.log` (stdout) and returns 0.

It never touches `chooseEnvironment`, `parts.chooser`, the abort listener or `spent`. Write it as an `Effect.gen`, not `async`, because the ratchet counts `async` (`packages/domain/unit/effect-ratchet.test.ts`).

`seedList` (`:178`) gets params and stays the only formatter:

- Under each seed's `  <name> — <description>` line, add one line per param, `      <param>: <what>`.
- The param entries come from `Object.entries(s.params)`, the same source `chooserPrompt` uses at `:195`.

The error paths that already call `seedList` (`:337`, `:345`, `:376`, `:381`) will show params too. That is fine and intended: the ticket says to extend `seedList`, not fork it. It also means some existing `verify-seed.test.ts` assertions on that stderr output may need updating.

**Unit test:** add `seedListing` to `apps/cli/unit/verify-seed.test.ts`. Use a fake `recipe` and the in-memory `SeedFiles` pattern that file already uses, and cover:

- a seed with params and a seed without;
- a refused directory;
- an empty root (prints `no seeds`, exits 0);
- a `files.list` failure (exits 2, not "no seeds");
- a recipe returning a string (exits 2);
- a recipe with **zero** environments that still lists its seeds. This case pins the point of this section.

### 2. "Outside a checkout, exit 2 as `seed run` does": today `seed run` does not do that

`recipeOf` calls `execFileSync('git', ['rev-parse', '--show-toplevel'])` directly inside `Effect.gen` (`apps/cli/src/verify.ts:173`). The only guard is `.pipe(Effect.catch((e) => Effect.succeed(\`cannot read the recipe: …\`)))` at `:181`.

In effect `^4.1.2` (`apps/cli/package.json:32`), a throw inside a generator is a defect, and `Effect.catch` does not catch defects. I checked this in this worktree: `Effect.gen(function*(){ throw new Error("boom") }).pipe(Effect.catch(…))` exits as a defect, not as the caught value. So today `verify seed` run outside a git checkout dies; it does not print a reason and exit 2.

The fix goes in `recipeOf`, not in `seed list`:

- Get `root` with `yield* Effect.try({ try: () => execFileSync(…).trim(), catch: (e) => e })`. The existing `Effect.catch` then turns the failure into *"cannot read the recipe: …"*.
- That one change gives `seed run`, `seed list` and `verify run` (`environmentFromRecipe`, `verify.ts:188`) the refusal the ticket expects.
- `seed write`, `seed merge` and `seed drop` pass `at` (`apps/cli/src/seed-branch-live.ts:315`), so git is never called on their path and they are unaffected.

What a unit test can check, and what it cannot:

- **Can:** `seedListing` with a `recipe` that answers a string exits 2 and prints that string. That is the unit-level claim standing in for the real case.
- **Cannot:** running from a directory that is not a git checkout means a real `git` and a real filesystem. Under 0060 §1 that is integration, and nobody runs that half inside a pass. The `Effect.try` change is checked by reading it in review.

### 3. Where the command and its definition go

**`cli.ts`**

- Move `seedNewCommand`, `seedMergeCommand` and `seedDropCommand` (`:1634`–`:1665`) unchanged, except that `'new'` becomes `'write'`.
- `verifySeedCommand` (`:1667`) becomes `seedRunCommand`, named `'run'`, with the same args and **no** `withSubcommands`.
- Add `seedListCommand` (`'list'`, `{ project: seedProject, noColor }`).
- The parent is `Command.make('seed', {}, …)`. With no verb it prints `commandHelp('seed')` and calls `exitWith(2)`, the same shape as `verifyCommand` at `:1713`.
- Register it in `root`'s subcommands, and drop `verifySeedCommand` from `verifyCommand`'s list at `:1720`.

**`Runners`** (`:650`–`:656`)

- Rename the `verifySeed` key to `seedRun`, rename `seedNew` to `seedWrite`, and add `seedList`. Then the runner names match the verbs, and the `never('…')` guards in `seed-branch-cli.test.ts` read correctly.
- Keep the files `verify-seed.ts` and `seed-branch.ts`, and the exported function names. Renaming modules is churn this ticket doesn't need; the `git grep "verify seed"` check is about strings, not identifiers.

**`commands.ts`**

- Add `define({ name: 'seed', group: 'everyday', effect: 'changes', … })` directly after `verify`.
- Use `'changes'`, not `'reads'`. `write`, `merge` and `drop` cut, land and remove branches (`apps/cli/src/seed-branch.ts:2`). With `'reads'`, `help.ts:35` would print *"reads only — it changes nothing"*, which is false.
- `task` must stay at or under 60 columns (`commands.ts:24`).

**Tests that pin the command list**

- `apps/cli/unit/help.test.ts:11` holds `ADR_GROUPS`, which says it is *"0121 §7's table, written out here so changing a group is a change in two places"*. Add `'seed'` after `'verify'` in `everyday` there.
- `doc/decisions/0121-the-cli-output-and-input-contract.md:192` already leaves `verify` out of that row. This ticket does not edit 0121; bringing that table up to date belongs with the out-of-scope documentation ticket.
- `apps/cli/unit/one-parser.test.ts` requires `root.subcommands` and `COMMANDS` to match, so the `define` and the `root` registration must land together.

**Parser tests**

Rewrite `apps/cli/unit/seed-branch-cli.test.ts`, which already captures parse results with fake runners, to cover:

- `seed run "list"` reaches `seedRun` with `sentence: 'list'`, and `seedList` is a `never` runner;
- each of `write`, `merge`, `drop` and `list` reaches its own runner;
- `seed` alone exits 2;
- `verify seed x` reaches no runner, and its exit equals `verify bogus`'s. Assert equality with `verify bogus` rather than a literal number, so the test pins "the ordinary refusal" without hard-coding whatever code the parser uses.

### Order

1. Make the `recipeOf` change and add `seedListing`, with its tests.
2. Restructure the command tree and the definitions.
3. Rename the strings the ticket lists. The `write-seed` skill's `SKILL.md:45` and `:50` become `lingtai seed run --name <name> "<sentence>"`.
4. Run `scripts/cli-doc.ts` last, so `doc/cli.json` and `doc/cli.md` come from the final definitions.

No event is added or read; none of the five commands appends to the log.
