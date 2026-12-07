# #1697: design note

## Where it goes

- **The reader** is a new `packages/verify/src/seeds.ts`. It lives in `@lingtai/verify` because `script.ts` is there and its `given:` parsing must use the same seed-name rule.
- **The `given:` parse** stays in `script.ts:103-113`.
- **The recipe side** is `verify-block.ts`, `settings.ts:208` (`verifyOf`) and `resolve.ts`.
- **The CLI side** is `apps/cli/src/verify.ts`, `cli.ts` and `verify-machine.ts`.
- **The prompt wiring** is `conduct.ts`, at the call that today passes each environment's `seed` to the acceptance action.

The ticket's line numbers in `environment.ts` have drifted. Today the seed field is at `:45` (`seed?: string | undefined`), `:87` (`seed: string | null`) and `:663` (`resolve(options.root, spec.seed)`).

## Decisions the ticket does not make

### 1. `seed:` is refused before the parse, not by the schema

The environment schema is a `z.strictObject` (`verify-block.ts:34`). Deleting `seed` from it would refuse the key with zod's generic unrecognised-key message, which does not name `verify.seeds`.

There is already a pattern for this: `retiredVerifyScripts` (`resolve.ts:620-626`, *"`verify.scripts` is `verify.cases` (0132 §1), refused by name before the parse"*), called at `resolve.ts:296`.

- Add a sibling, `retiredEnvironmentSeed`, beside it.
- It walks `verify.environments.*` in the raw recipe and returns one sentence per environment that has `seed:`, for example `verify.environments.web.seed: a seed is a directory under verify.seeds with a SEED.md (0132 §12)`.
- Then delete `seed` from the schema, and drop `'seed'` from the path loop at `verify-block.ts:63`.
- The comment at `verify-block.ts:10` (*"Whether `seed` is executable is a run-time question"*) goes too.

### 2. A recorded block that still says `seed:` must stay readable

`conduct.ts:2543` parses the verify block that an attempt's own `StepsResolved` recorded, using `RecordedVerifyBlock`. If that fails to parse, the attempt is `'unreadable'`, and `acceptanceScriptCheck` then answers `{ _tag: 'Unreadable' }` (`conduct.ts:2576`).

An attempt that began before this lands recorded an environment with `seed:`. Once the strict schema no longer knows the key, that attempt turns `Unreadable` mid-flight.

- Strip `seed` from each recorded environment before the parse. Do it the way `casesPathOfRecorded` strips `scripts` (`verify-block.ts:177-184`, *"`rest` is the block without `scripts`, for `VerifyBlock` (which is strict and would refuse it)"*).
- Add a test beside `verify-block.test.ts:185` (*"RecordedVerifyBlock reads what VerifyBlock refuses, so an attempt begun before stays readable"*). In it, a recorded environment with `seed:` reads, and today's block refuses it.
- Whether such an attempt exists is settled by the log: look for a `StepsResolved` whose `data.recipe.verify.environments.*.seed` is set.

### 3. `verify.seeds` is an optional key with its default in `verifyOf`

Do not put a default in the schema. The block's comment (`verify-block.ts:5-7`) says *"a default would put the block into every project's `configHash`"*.

- Add `seeds: z.string().optional()`, checked with `whyThePathEscapes` exactly as `example` is (`verify-block.ts:146-155`). It needs no placeholder check.
- Export `DEFAULT_SEEDS = 'e2e/seeds'` beside `DEFAULT_CASES` (`:19-20`).
- `verifyOf` gains `seeds: recipe.verify?.seeds ?? DEFAULT_SEEDS`.

### 4. One rule for a seed's name, shared by the reader and the parser

Today `given:` takes `\w+` (`script.ts:105`), which refuses `pr-history`, and a seed directory can easily be named that way.

- Export `SEED_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/` from `seeds.ts` and use it in both places.
- **In `given:`:**
  - The name is the first whitespace-delimited token after `given:`.
  - A first token that fails `SEED_NAME`, or no token at all, is a parse refusal: `given: needs a seed name: given: <seed> <sentence>`.
  - What follows the token is trimmed. Then one leading `——`, `—` or `--` is stripped, checked longest first, and the result is trimmed again.
  - `account——a user` with no space is one token and is refused. Write the separator with spaces around it.
- **In the reader:** a directory whose name fails `SEED_NAME` is refused with that reason.

The `Step` type becomes `{ kind: 'given'; line; seed: string; sentence: string }`, so the old `args` field cannot survive by accident.

### 5. The reader is a pure parse plus a list behind a port, so its tests stay unit tests

0060 §1 counts a temporary directory as the filesystem, which would make the ticket's five tests integration tests. Split the reader in two:

- **`parseSeedMd(dir: string, text: string)`** is pure and returns `{ name, description, params, body, dir } | { dir, reason }`.
  - The frontmatter is read with `yaml`. Add `"yaml": "^2.8.1"` to `packages/verify/package.json`; that is the version `packages/recipe` already uses.
  - **Refused:** no frontmatter fence, YAML that does not parse, a `name` or `description` that is missing or not a string, and a `name` that differs from the directory's base name.
  - **`params`:** if absent it is `{}`. Scalar values are converted with `String()`, so `count: 3` reads. A nested map or a list is refused.
- **`readSeeds(root)`** returns `Effect<{ seeds, refused }, never, SeedFiles>`.
  - `SeedFiles` is a small service: `list(dir)` returns the subdirectories, `read(file)` returns the text or `null` when the file is absent, and either can fail.
  - A missing root gives an empty result.
  - A subdirectory whose `read` returns `null` is skipped silently, which covers a helper folder.
  - A failed `read` refuses that one seed with the error message, and the rest are still listed.
  - A failed `list` of the root fails the whole read. An empty result there would be the very "taken as empty" outcome the Edges forbid.
- The unit tests feed `SeedFiles` from an in-memory map. The Node implementation (`readdir`/`readFile` inside `Effect.tryPromise`) is a few lines at the edge.
- Nothing outside the tests calls `readSeeds` in this ticket; the runner and acceptance-agent tickets do. Do not wire it anywhere to give it a caller.

### 6. The port and `run.ts`

- `ports.ts:41` becomes `type Seed = (seed: string, sentence: string) => Effect.Effect<void, SeedFailed>`. Its doc comment becomes *"`given: <seed> <sentence>`. An absent port means no seed runner."*
- `stepName` (`run.ts:116-117`) prints `given: ${seed} ${sentence}`, trimmed so that an empty sentence leaves no trailing space.
- `run.ts:313-318` keeps `broken(...)` for an absent port. The ticket's Watch out is exactly that path.

### 7. What to do with `--seed` and `commandSeed`

- `--seed` stays declared in `cli.ts:1563-1589`. If it were removed, the parser would reject it as an unknown flag and could not explain. When it is given, the command refuses with `--seed is gone: a seed is a directory under verify.seeds with a SEED.md`, before it starts anything. This replaces the check at `verify.ts:393-394`.
- `commandSeed` (`verify.ts:83-190`) no longer has a caller once `environment.seed` and `options.seed` are gone. The `seed` field it feeds (`verify.ts:280-283`, `:332`, `verify-machine.ts:334-356`) is deleted with it.
- Whatever reads process-group records left by a seed before a restart (#1648) is not touched here. A record written before the upgrade still has to be cleaned up, and the runner ticket decides that reader's shape.

### 8. The acceptance prompt stops naming seeds; it is not rewritten

`acceptanceText` builds its seed list from `s.seed` (`acceptance-action.ts:107`), which `conduct.ts` takes from each environment. That field is gone.

- Drop `seed` from the action's `seeds` dependency and stop passing it in `conduct.ts`.
- The prompt then takes its existing empty branch at `:132`, *"The recipe declares no seed. Use no `given:` lines."*
- What the agent is told about `SEED.md` is the acceptance-agent ticket's job. Do not write new prompt words here.

### 9. `e2e/example.md`

- The template line (`:7`) becomes `- given: <seed> —— <one sentence: the state this case needs>`.
- The bullet at `:12` says that `given:` names a seed directory under `verify.seeds` and describes its state in a sentence.
- The `## Seeds` section (`:19-22`) drops its JSON signatures and keeps the prose of what `project` and `prHistory` make. Converting those two seeds is the conversion ticket's job.

## Owed by the operator, not the agent

If the conducting recipe at `~/.lingtai/lingtai/recipe.yml` still has a `seed:` in an environment, then after the restart that loads this code it is refused when it resolves, and `conduct.ts` answers `stage: "recipe"` for every ticket. Remove that line on the conducting machine after the restart, not before it. The PR body should say so.

## Checks

Everything above is reachable by `pnpm test`:

- the `parseSeedMd` cases;
- `readSeeds` over an in-memory `SeedFiles`, including the folder without `SEED.md`, a failed `read` and a failed root `list`;
- `parseScript` for `——`, `—`, `--`, no separator, an empty sentence, the old JSON form read as a sentence, and a bad name;
- the recorded-block test and both refusals by name.

No claim here needs `pnpm test:integration`.
