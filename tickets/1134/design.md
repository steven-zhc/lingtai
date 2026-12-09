# Design note for #1134: the remaining #790 faces and the assertion

## Start from attempt-1, path by path

`agent/1118-attempt-1` (`58f09953`) already did this pass for these packages. The #1133 note (`tickets/1133/design.md`) took that commit's conductor and daemon half. The other half is this ticket's.

The files are safe to take as they are. `git diff --stat 24a568e5 HEAD` is empty for every file attempt-1 changed under:

- `packages/{actions,agent,github,recipe,repo,setup}`;
- `packages/conductor/src/{create-app,repository-list}.ts`;
- `apps/cli/src/{setup-build,world}.ts`;
- `apps/cli/unit/{agents,first-project,setup-build}.test.ts`.

So `git checkout 58f09953 -- <path>` gives the right file for those paths. Do not take attempt-1's `apps/cli` files outside that list: they are #1133's, and #1133 has already landed them. Do not take its `effect-ratchet.test.ts` or `faces.json` either. Write those two by hand from the decisions below.

Attempt-1 is right about most entries. It is wrong about three.

## The ticket's lists are stale; read the faces, not the names

`jq '[.[]|select(.until=="#790")]|length'` on `packages/domain/unit/effect-ratchet.faces.json` prints 21 today. The baseline already reads 0/0 on every line (`effect-ratchet.baseline.json:2-12`), so the work is in `faces.json`.

Four names in the ticket have no face left in the source: `deliverFace`, "the agent runtime faces", "the setup faces" and "the worktree faces". `rg 'Effect\.runPromise'` over the six packages finds only the 21 listed functions. Say so in the PR body, and do not hunt for them.

Ten of the 21 faces are not named in the ticket. Each is decided by the ticket's own rule: keep it only if a host calls it.

| Face | Caller today | Decision |
|---|---|---|
| `askEveryRuntime` | `packages/setup/src/runtimes.ts` | delete; take attempt-1's `runtimes.ts` |
| `appInstallations`, `installationRepositories` | `setup/src/list-repositories.ts`, `apps/cli/src/world.ts` | delete; take attempt-1's versions |
| `resolveLocalRecipe`, `readRecipeKey`, `setRecipe` | `apps/cli/src/setup-build.ts:90,430,549,562`, `setup/src/apply-setup.ts` | delete; take attempt-1's versions |
| `runGitHub` | `github/src/client.ts:790-798` builds the promise `GitHubClient` the board holds (`apps/board/src/lib/recipe.ts:23`) | keep, `0101 §7`, with attempt-1's `why` |
| `readFileFace`, `replaceFileFace` | `diskFiles` (`recipe/src/files.ts:84`), which the board calls at `apps/board/src/lib/recipe.ts:441` | keep, `0101 §7`, with attempt-1's `why` |
| `claudeCodeAuth` | see below | keep, `0101 §7`; **not** attempt-1's `#1118` |

As in #1133, the ticket's keep list of six is the minimum, not the whole set.

`runCommand`'s `why` names `conduct.ts:288`, but that is stale. Its only production caller is the default `run` seam at `packages/setup/src/trial-build.ts:68`, which attempt-1 already moves.

## Where attempt-1 is wrong

### `claudeCodeAuth`: a host does reach it

Attempt-1 kept it with `until: "#1118"`. That is the parent epic, so the face would point at an issue that closes. The face is reached from a host by this chain:

1. `apps/board/src/app/actions.ts:1013` passes `signedIn: signedInHere`.
2. `signedInHere` is built by `signedInProbe` (`packages/conductor/src/projects.ts:140-160`).
3. `signedInProbe` calls `r.checkAuth?.(env)` on every runtime.
4. For Claude Code, `checkAuth` is `packages/agent/src/claude-code.ts:423-425`, which is `claudeCodeAuth`.

**Decision:** `until: "0101 §7"`. The `why` names `apps/board/src/app/actions.ts` and the chain in a few words. `checkFaces` only checks that the named host file exists (`effect-ratchet.test.ts:460-469`).

Making `Runtime.checkAuth` an Effect would not help. `signedInProbe` has to hand `@lingtai/recipe` a promise (`SignedIn`, the comment at `projects.ts:148`), so the run would only move into `packages/conductor`.

`codexAuth` follows the same rule. Its `why` names only `apps/board/src/lib/recipe.ts:17,472,517`, plus `apps/board/src/app/actions.ts` through `signedInHere`. Drop the "Runtime.checkAuth callers" wording: the ticket says the `why` names host callers only.

### `actionRunFace`: the ticket says delete it, and nothing in production calls it

Attempt-1 kept it with `#1118`. Two facts make it test-only:

- No host imports `@lingtai/actions`: `rg` over `apps/board/src` and `apps/site/src` finds nothing.
- In production, `conduct.ts` builds ports, not promise `Action`s (#1056).

The only production use of the promise `Action` shape is `run-attempt.ts:2331`, `pipelineActions.map(promiseAction)`. It is handed to `outcomeOf` (`step-outcome.ts:330-339`), which reads `name`, `kind` and `yields` and nothing else (`step-outcome.ts:75-76`).

The face is not a free function, though. It is the `run` that `promiseAction` puts on every `Action` (`action.ts:843-857`). Thirteen `create<Kind>Action` factories, plus `actionsFromRecipe`, return `promiseAction(make<Kind>Action(spec, <kind>PortDepsFrom(deps)))`. If you inline the run, the ratchet counts it and goes red at 0.

**Decision:** move the promise shape out of `src` and keep the port registry in it.

1. **`outcomeOf` reads metadata only.** Change its `actions` parameter to `readonly Pick<Action, 'name' | 'kind' | 'yields'>[]`. Then `run-attempt.ts:2331` passes `pipelineActions` directly and drops the `promiseAction` import.
2. **The registry stays in `action.ts`; the run moves out.** Replace `promiseAction` and `actionRunFace` with an exported `actionOver(port, run): Action`. It builds the object and does `portsOf.set(action, port)`, so `fromPromiseAction`'s WeakMap round trip (`action.ts:863-871`) keeps working. `fromPromiseAction` and `liftPromise` stay; neither runs anything.
3. **New file `packages/actions/test/promise-actions.ts`** holds:
   - `promiseAction = (port) => actionOver(port, (c) => Effect.runPromise(port.run(c)))`;
   - the 13 `create<Kind>Action` factories and `actionsFromRecipe`, one line each over the already-exported `make…` and `…PortDepsFrom`;
   - `runActionPipeline`, with the body it has at `action.ts:1236-1238` today.
   
   `test/` is outside the count, which scans `<pkg>/src` only.
4. **Package export.** Add `"./promise-actions": "./test/promise-actions.ts"` to `packages/actions/package.json`, the way conductor exports `./memory-tickets`. Then `packages/conductor/unit/{step-matrix,attempt-steps}.test.ts` and `packages/recipe/unit/plugin.test.ts` can import it.
5. **Remove the moved names** from `packages/actions/src/index.ts`.

Each test file's diff is then its import line, as in #1133. **For `runActionPipeline`, use this helper instead of attempt-1's inlined test rewrites.** Take only attempt-1's `packages/actions/src/command.ts`. Do not take its `action.ts`: it exports `portOptions` only to serve the inlining.

`run-attempt.ts:1099` still maps `options.actionsAt(...)` through `fromPromiseAction`. That function is pure, so leave it alone.

## The assertion

Add one `it` in `describe('the Effect ratchet …')`, beside *has the counted packages as the baseline keys* (`effect-ratchet.test.ts:917`). It reads the real `faces` and expects this list to be empty:

```ts
faces.filter(e => e.until === '#790').map(e => `${e.file} ${e.fn}`)
```

The `toEqual([])` diff then names every offender, and the title says why: *no face waits on #790, which has ended*.

Do not build this into `checkFaces`. Its fixture at `:807` uses `until: '#790'` as the example of a valid entry. A fixture is about shape; the closed epic is a fact about the real file.

Comment and message updates:

- **"The PACKAGES comment".** The PACKAGES comment itself (`:31-35`) already says *Decided when #790 ended (#1116)*. What reads as unfinished is the file header it belongs to: `:3` says "#790 moves the packages below over one at a time", and `:12` says faces are "kept for callers not yet moved (#790)". Rewrite both to say:
  - #790 has ended, every package is held at 0/0;
  - a face stays only where a host reads through it (`0101 §7`), or under a named issue still open.
- **`:471`.** The refusal's example `as "#790"` becomes `as "#1118"`.
- **`:365` and `:981`.** These cite #790 as the history of 0101 §6. Leave them.

The two `#1118` entries from #1133 (`rate-snapshot.ts` and `control.ts`) pass this assertion, and they are out of scope here.

## Checks

| Check | What it covers |
|---|---|
| `HOME=/nonexistent pnpm test` | the ratchet: every kept face is in shape, every named host file exists, the baseline is 0/0, the new assertion holds; the moved unit tests |
| `pnpm typecheck` | a face deleted while something still calls it (the board imports `codexAuth`, `resolveRecipe`, `saveRecipeText`, `git`, `refSha`, `mirrorBranchSha`, `diskFiles`); the integration files under `packages/actions/integration/*`. Nothing else checks those integration files before the merge, so their diff is the import line only |
| `pnpm lint`, `pnpm fmt:check` | — |
| after the merge | `pnpm test:integration`. Nothing here touches a `"use client"` graph, so `apps/release/integration/build.test.ts` should not move |

Before committing:

- `jq '[.[]|select(.until=="#790")]|length' packages/domain/unit/effect-ratchet.faces.json` prints `0`.
- `git diff HEAD | wc -c` is far below 400,000. Attempt-1's package half was 76,636 characters. Give the figure in the PR body.

## Edges

- **A read that fails through a moved caller:**
  - Where the old wrapper was `Effect.tryPromise`, the typed error goes through `Effect.mapError` with the same message. This applies to `previewSetup`, `applySetup` (`setup/src/apply-setup.ts:79,110`) and `trial-build`.
  - A defect now stays a defect instead of becoming a `SetupWriteError`. Do not add `catchAllDefect` (as in #1117 and #1133).
- **Shutdown and interruption:** the moved callers no longer start a root fiber, so a drain's interrupt reaches the twin. No kept face changes behaviour.
- **Two passes at once, a pause, a retry, a stale page:** these do not apply. No event, projection or snapshot changes.
- **A null or unknown value:** `signedInProbe`'s `checkAuth?.()` optional call is unchanged.
- **Cost to later tickets:**
  - The new test is red only on an entry that reads `#790`.
  - A `0101 §7` entry goes red only if the host file it names is deleted. It does not check that the file still imports the face, so the claudeCodeAuth `why` can go stale silently.
  - `@lingtai/actions/promise-actions` is a test export that a later test can grow onto.
