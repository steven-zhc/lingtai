The ticket already gives the shape: delete the check everywhere and change nothing else. This note covers only what the ticket leaves open — where the new test goes, which files have to be edited or `pnpm typecheck` fails, and one wording decision.

## Where the new unit test goes

Put it in `packages/conductor/unit/conduct-before-the-claim.test.ts`, which already does this job. Its header says it covers *"Everything the conductor refuses before it claims anything, against fakes, with no database"* (`:1-3`). It also already has the negative assertion the ticket wants: `expect(built).not.toMatchObject({ stage: 'recipe' })` (`:389`).

- Build it from `once`, `fakeGitHub` and `fakePorts` (`../test/one-attempt.ts`).
- `fakeGitHub` serves the recipe only at ref `main` (`packages/conductor/test/one-attempt.ts:511`: `ref === 'main' ? recipe : null`). So the fixture project is already "registered against `main`", and the case is: `RECIPE` edited to `mode: team`, `branch.personal: p`.
- Before writing the test, run it against today's code and see it fail with `stage: 'recipe'` and the *"the rules and the merge target are different branches"* text. That proves the fixture really sets up the divergence. If it does not fail, the recorded `ref` is reaching `resolved.ref` some other way: find it in `projects.ts:109-111` and set it to `main` explicitly.
- For *the worktree base is `p`*, assert what `fakePorts`' `did` records when the worktree is provisioned, rather than calling `branchOf` directly. The ticket is about what the pass does, and `branchOf` is already pinned by `packages/recipe/unit/settings.test.ts`. Read `fakePorts` first to see which entry carries the base.
- A team recipe may need `runtime.assignee` to resolve (#1310). If so, add it to the fixture and leave the code alone. A refusal for any other reason is not this ticket's.

## Files that break `pnpm typecheck` if left alone

`pnpm typecheck` also checks the integration half, so an integration file that still imports a deleted name fails it even though nobody runs that file.

- `apps/cli/integration/doctor-recipe.test.ts:18` imports `recipeGovernsItsBase`. Its cases at `:140-158` are deleted, and the import line is trimmed.
- `packages/conductor/unit/onboard.test.ts:17` imports `governingEffect`. Every case using it (`:44-160`) is deleted. Any other case in that file, such as the `--main` check, stays.
- `doctor.ts:160` and `onboard.ts:22` import `baseDivergence` from the recipe package. Those import lines go.
- `conduct.ts:232` imports it too. Delete the import along with the block at `:1096-1111`.

The rest of the files listed in the ticket only lose cases or comments.

## What stays

- **The slug comment at `conduct.ts:1101-1106`** goes with the block. `#352`'s `--local <dir>` reasoning existed only for that sentence. Check whether `options.client.owner` is still read nearby after the deletion; if nothing reads it, there is nothing to tidy.
- **Comments in old design notes** (`tickets/352/design.md`, `357.md`, `723.md`, `1085.md`, `1091.md`, `1307.md`, `aggregate-audit.md`) are records of past tickets. Leave them alone. The `Done when` grep covers only `packages/*/src apps/*/src`.
- **`packages/recipe/unit/settings.test.ts:225`** names `baseDivergence` in a comment listing who reads `branchOf`. Remove that name and leave the test itself.

## Wording at `projects.ts:109-111` and `project/src/local.ts:55-58`

Don't just cut the clause. Replace it with the fact that is now true: the recorded base is printed (`recipe <hash> from <ref>`, the board) and nothing decides from it. The landing branch is `branchOf(recipe)` (`settings.ts:310-318`). Without that sentence, the next reader sees a recorded value with no reader and adds a check again.

## The ratchet

Deleting `governingEffect` (an `Effect.fn`) and `recipeGovernsItsBase` removes code and adds none. If `effect-ratchet.test.ts` reports a lower count for `conductor` or `cli`, lower `effect-ratchet.baseline.json` in the same commit. It must never go up.
