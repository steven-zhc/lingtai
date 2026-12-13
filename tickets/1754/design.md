# #1754 — `seed show`: design note

## Where it goes

All of the logic goes in `apps/cli/src/verify-seed.ts`, beside `seedListing` (`:268`). Wiring it in takes three small edits:

- **Runner.** In `apps/cli/src/cli.ts`, add a `seedShow` runner. It goes beside `seedList` in the runners type (`:655`) and in the lazy-import implementation (`:671-674`, `const { seedListing } = yield* lift(() => import('./verify-seed.ts'))`).
- **Command.** Add a `seedShowCommand` shaped like `seedDropCommand` (`:1667`, `{ name: Argument.String('name'), project: seedProject, noColor }`).
- **Registration.** Append the command to `Command.withSubcommands([... seedDropCommand, seedListCommand])` at `:1737`. Because the argument is required, the parser refuses a missing name with the usage. You write no code for that.

Then add the usage text and examples in `commands.ts` and run `pnpm docs:cli` (`package.json:26`, `node scripts/cli-doc.ts`) to regenerate `doc/cli.json` and `doc/cli.md`.

## The decision: extract three pieces so nothing is written twice

The ticket forbids a second reader and a second param formatter. Today the pieces `seed show` needs are inlined, so it can only reuse them if they are pulled out first. Do these extractions in `verify-seed.ts`. Each one is moved code, and the output of `seed list` and `seed run` must not change.

1. **Param lines.** Make `paramLines(params)` out of the inner `Object.entries(s.params).map(([param, what]) => \`      ${param}: ${what}\`)` in `seedList` (`:182`).
   - `seedList` calls it.
   - `seed show` prints `  params:` followed by `paramLines(...)`, or `  params: none` when the map is empty.
   - The six-space indent in the ticket's sample is exactly this function's output. Do not re-indent it.
   - `chooserPrompt` (`:199-202`) formats params a different way, for a model, and stays as it is.

2. **Lookup by name.** Make `namedSeed(seeds, refused, name, seedsDir)` out of `verifySeed`'s `--name` branch (`:362-371`). It returns the `Seed` or the refusal string.
   - The refusal string is `no seed named … under …` or `the seed … is refused: …`.
   - It matches a refused entry by the base name of its `dir`, as `:363` does: `r.dir.replace(/\/+$/, '').split('/').pop() === options.name`. A refused seed has no parsed `name`; `RefusedSeed` is `{ dir, reason }` (`packages/verify/src/seeds.ts:29`).
   - `verifySeed` and `seedShow` both call it. Both then print `seedList` to stderr and return 2, as `:370` does today. This is how the refused name gets "the same answer as `seed run --name`" from code rather than by copy.

3. **Recipe, then read.** Pull the shared prefix of `seedListing` (`:274-286`) into one Effect: `parts.recipe` → `readSeeds(resolve(options.root ?? facts.root, facts.seeds))` with `SeedFiles` provided → the two exit-2 refusals.
   - It returns either `{ facts, root, seeds, refused }` or an exit code.
   - `seedListing` and `seedShow` call it.
   - `verifySeed` reads at `:313` *after* it chooses the environment, so leave `verifySeed` alone. Changing its order is out of scope.

Write `seedShow` as an `Effect.gen` with the same signature as `seedListing`: `(options: { project, name, root? }, world, parts: Pick<SeedParts, 'recipe' | 'seedFiles'>)`. Do not add an `async` function: `packages/domain/unit/effect-ratchet.test.ts` counts them, and its baseline is never raised.

## What gets printed, and from where

Everything below goes to `world.log`. Refusals go to `world.err`, as in `seedListing`.

- **Name and description** come from the `Seed` (`seeds.ts:16-24`).
- **`dir:`** is `relative(root, seed.dir)`, where `root = options.root ?? facts.root`. That is the same root the read was resolved against (`verify-seed.ts:279`). `SeedFiles.list` returns full paths (`seeds.ts:39`, "The subdirectories of `dir` (full paths)"), so in a test whose fake lists `${root}/e2e/seeds/x` this prints `e2e/seeds/x`.
- **The taken line** comes from `seed.taken`, mapped three ways:
  - `{ kind: 'if' }` → `taken-if: <command>`
  - `{ kind: 'when' }` → `taken-when: <description>`
  - `null` → `taken: the last command's exit`

  The comment at `seeds.ts:23` gives the meaning of `null`: "`null` is the last command's exit".
- **The body is printed as read, unchanged.** `parseSeedMd` keeps the `taken-` line inside `body` (`seeds.ts:89`, `const body = fenced[2] ?? ''`, from which the taken line is only *read*, at `:90-101`). So the taken line appears twice: once in the header and once as the body's last line. That is correct. Do not strip it from the body: the ticket says "the body of SEED.md, as read". Print a blank line between the header and the body, and trim only the body's trailing newline so the output does not end on an empty line.

## Tests

Add the tests to `apps/cli/unit/verify-seed.test.ts`, which already drives `seedListing` with a fake `SeedFiles` and a recording world. Cover the six cases in the ticket's *Done when*. Add two assertions as well:

- the unknown-name and refused-name tests also assert that `seedList` follows on stderr;
- one test asserts that `seed list`'s output is byte-for-byte unchanged after the extractions.

No test reads `e2e/seeds/`.

Every check is in the unit half. Nothing here needs `pnpm test:integration`. The parser's refusal of a missing name is the one thing that depends on the `effect/cli` wiring. If there is an existing unit test that parses `seed` argv, extend it; `seed-branch-cli.test.ts` also mentions `seed list`, so look there first. Otherwise the regenerated `doc/cli.json` is what records the required argument.

No event, lock or log is involved. No log entry can decide anything about this verb.
