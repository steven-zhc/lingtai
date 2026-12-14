## Shape of #1770: the generic example template

### Where the constant lives: not where `WRITE_SEED_SKILL` is

The ticket asks for one path constant "as `WRITE_SEED_SKILL` is". That constant lives in `apps/cli/src/write-seed-skill.ts:6`, and the file itself says why: *"Dependency-free on purpose: the release build imports it and nothing else from the CLI"* (`write-seed-skill.ts:3`–`4`). This template has a reader the skill doesn't have, which is the conductor. `@lingtai/conductor` cannot import from `apps/cli`, because the CLI depends on the conductor (`apps/cli/package.json`, `"@lingtai/conductor": "workspace:*"`). So the constant does not go beside `WRITE_SEED_SKILL`.

- **Constant:** put it in a new dependency-free file, `packages/recipe/src/example-template.ts`. Export `EXAMPLE_TEMPLATE = 'apps/cli/assets/e2e/example.md'` and re-export it from `packages/recipe/src/index.ts`. The conductor, actions and CLI all depend on `@lingtai/recipe` already. `DEFAULT_EXAMPLE` sits in `verify-block.ts:20`, which imports zod and `@lingtai/env`, so the new constant gets its own file and the release build doesn't pull those in.
- **Release build:** `apps/release/src/build.ts` imports the constant by relative path, `../../../packages/recipe/src/example-template.ts`, the way it imports the skill's (`build.ts:25`). It copies the file the way it copies the skill (`build.ts:83`–`84`), whose comment states the rule this relies on: *"at the relative path `seed write` reads it from under `repoRoot()`, which is `dist/` once bundled"*.
- **Asset:** the file goes at `apps/cli/assets/e2e/example.md`. That puts it beside `assets/skills/write-seed/`, as the ticket's Fix asks, and its folder matches where it lands in a project. Don't put it inside the skill's directory: `verify init` copies only `SKILL.md` to `.claude/skills/write-seed/` (`verify-init.ts:61`, `:546`).

Both readers use `resolve(repoRoot(), EXAMPLE_TEMPLATE)`. The CLI already reads the skill that way (`verify-init.ts:668`, `seed-branch-live.ts:174`). The conductor already calls `repoRoot()` for Lingtai's own checkout (`git-refs.ts:49`).

### The conductor: a second port, not a changed `example`

`readExampleIn` turns every failure into `null`: *"or null where it is not there or cannot be read (#1646)"* (`packages/conductor/src/verify-cases.ts:12`–`16`). Returning the template from that port would bury a broken install in the same `catch`. The ticket's edge forbids that: *"never a quiet fall back"*.

- **New port:** add `template: () => Effect.Effect<string, Error>` to `AcceptancePortDeps` (`packages/actions/src/acceptance-action.ts:94`). Add a matching promise form to `AcceptanceActionDeps` (`:124`) and lift it in `acceptancePortDepsFrom` (`:141`).
- **Reader:** wire it in `conduct.ts` beside `example:` (`conduct.ts:5301`). Its reader, `readTemplate`, goes in `verify-cases.ts` beside `readExampleIn`, and its error message names the absolute path.
- **When it is read:** only when `example === null`. A project that keeps its own file never depends on the install's copy.
- **When it fails:** return `did-not-finish` with evidence ``the example template at `<path>` could not be read (<message>), so no agent ran``. This copies the unreadable-seeds branch just above it (`acceptance-action.ts:562`–`568`). It is checked before an agent is paid for, as that branch is.
- **The prompt:** `acceptanceText` (`:189`) always gets text, so the `example === null` sentence at `:220`–`222` is deleted. Pass whether the text is the project's own or the template, and change the lead-in sentence to match. For the project's file keep *"This is the example the project keeps. Follow its format exactly"*. For the template, say the project keeps none at `verify.example`, that this is Lingtai's generic one, to follow its format, and to take routes from the ticket rather than from the example. The routes rule is already the prompt's own: *"invent none they do not name"* (`:232`).
- **Kept as it is:** when the project's own file exists but can't be read (EACCES, for example), `readExampleIn` still returns `null`, so the agent is now shown the template where it used to get the sentence. The ticket doesn't ask to separate *absent* from *unreadable* there. Leave it, and leave the `readExampleIn` comment saying so.

### `verify init`

- **Facts:** add `example: verify.example` to `InitFacts`, filled where `seeds` is (`verify-init.ts:662`).
- **Reading the template:** add an `exampleText` part next to `skillText` (`:108`, `:668`). Read it right after the skill (`:440`), before the seed agent is paid for. On failure, `world.err` *"cannot read the example template at <path>: <message>; nothing was written"* and return 2. Handle this explicitly rather than letting it escape as the skill's read does today.
- **Writing:** add `yield* put(join(facts.root, facts.example), template)` after the skill (`:546`). It reaches `parts.create`, the same exclusive create the seed and skill files use, so it already makes folders, never replaces a file, and the existing `wrote` / `left alone, it exists` loops (`:547`–`548`) print it with nothing else needed.
- **The extra line:** after those loops, print one more line only when the example's path is in `written`: that it is the example the acceptance agent follows when it writes cases, that editing it changes how cases are written, and that it may be left as it is. Nothing new is needed for a *no*, a Ctrl+C or a failed `put`, because all three return before `:539` today.

### The template's text

Write it fresh. Don't trim this repository's `e2e/example.md`. It keeps the line grammar (`given:` / `do:` / `check:` / `look:`), `do: open /path at <W>×<H>` with the 1280×720 default, choosing a seed for the lowest kind of data, and what a seed does not give. Every route is a placeholder like `/path`. Leave out `/p/demo`, `task_view`, *daemon*, the board, `doc/reference.md` and the `web` environment, all of which appear in the first lines of today's file (`e2e/example.md:3`–`8`).

### Tests (unit only)

- **`packages/actions/unit/acceptance-action.test.ts`:**
  - with `example` returning `null` and `template` returning a marker string, the prompt holds the marker and not *"The recipe names no example file"*;
  - with a failing `template`, the verdict is `did-not-finish`, the evidence names the path, and no agent is run;
  - with a project example, `template` is never called.
- **`apps/cli/unit/verify-init.test.ts`:**
  - the example path is created at `facts.example`, including a non-default nested one, and the explanatory line is printed;
  - an existing file is listed as left alone and the line is not printed;
  - a failing `exampleText` writes nothing and returns 2.
- **The asset itself:** a unit test reads `EXAMPLE_TEMPLATE` from the checkout, as `apps/cli/unit/seed-branch.test.ts:29` reads the skill. It asserts the file exists, holds the four step keywords, and doesn't match `/\/p\/|task_view|daemon/`. Don't pin the whole text.
- **The release copy:** this is checked only by `apps/release/integration/build.test.ts:99`, the 803-second half, which a pass can't run. Add an `existsSync(join(first, EXAMPLE_TEMPLATE))` beside that line for after the merge. Before the merge, the stand-in is the asset test above plus `pnpm typecheck` on `build.ts`'s import.

### ADR

ADR 0132 §1 and §13 already say *"`verify init` writes the generic one where none is there; the cases agent is shown it in its place"* (`8db265931`). Nothing here contradicts it, so no new ADR file is needed.
