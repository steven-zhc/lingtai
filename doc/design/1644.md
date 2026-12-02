# #1644: design note

## Where it goes

Three places. Each one is independent of the others.

**1. `packages/recipe/src/verify-block.ts`** is the schema. Copy the pattern of `sandbox-block.ts:34`. Mount it at `recipe.ts:3522` as `verify: VerifyBlock.optional()`, right next to `sandbox: SandboxBlock.optional()`. That comment gives the reason there is no default: *"a default here would put the block into every project's `configHash` (`sandbox-block.ts`)"*. You don't need to change `unknownKeys`, because it reads `Object.keys(Recipe.shape)` (`resolve.ts:672`).

Leave `scripts` and `example` without a default inside the block as well. A recipe that writes `verify: { environments: … }` should not get two strings in its hash that nobody wrote. Add `verifyOf(recipe)` to `settings.ts`, written the way `concurrencyOf` is (`settings.ts:191`, `recipe.runtime.concurrency ?? 2`). It returns `scripts ?? 'e2e/tickets/{{issue}}.md'`, `example ?? 'e2e/example.md'` and `environments ?? {}`. Everything else reads the block through this accessor and never directly.

The refinements are all decided from the text alone, so all of them live in the block's `.superRefine`:

- **`scripts` and `example`** go through `whyThePathEscapes` (`recipe.ts:452`). `scripts` must also contain `'{{issue}}'`; reuse `THE_PLACEHOLDER` (`recipe.ts:480`) and don't spell it again. At run time the expanded path goes through `thePathForThisTicket` (`recipe.ts:564`), which is 0105 §10's "judged twice".
- **`runs-on` and `run`** are `z.string()` refined to `'local'` and `'ai'`. Don't use `z.literal`, because the refusal has to say *"only `local` until 0.18 (`runs-on: docker` is 0132's *Not built yet*)"*, and a literal's built-in message can't name the release.
- **`workdir`** goes through `whyThePathEscapes` and defaults to `.`.
- **`seed`** also goes through `whyThePathEscapes`. 0132 §6 calls it *"the seed entry, a path in the repository"*, so it is a path and not a command line. At run time it goes through the existing `commandSeed` port (`apps/cli/src/verify.ts:52`) as the quoted absolute path, so it runs as `<path> <name> '<json>'`. That means it has to be executable. If it isn't, each `given:` comes back as `SeedFailed`, which the runner already turns into `broken`.
- **`timeout`** uses the same duration string and leaf refinement as `run:`'s `timeout` (`recipe.ts:140`), with a default of `'120s'`. This default sits inside a block somebody wrote, so the hash rule doesn't apply to it.
- **`env`** is `z.record(z.string(), z.string())`. **The refusal reads the *value*, not the key.** A value containing `$LINGTAI_…` or `${LINGTAI_…}` is refused, using `PREFIX` from `@lingtai/env` (`recipe.ts:11`). The refusal sentence is modelled on `ExtensionEnvNames` (`recipe.ts:102-116`). A *key* starting with `LINGTAI_` is legal, and it has to be: Lingtai's own environment (#1645) is 022's `env.sh`, which sets `"LINGTAI_HOME=$H" "LINGTAI_BOARD_PORT=$PORT"` (`doc/experiments/022/env.sh:11`). Those are one-off values, which is exactly what 0132 §6 allows. What §6 forbids is passing the conductor's own value through.

**2. `packages/verify/src/environment.ts`**, exported as `@lingtai/verify/environment`. It is a separate export for the same reason `./playwright` is one (`packages/verify/package.json` `exports`): it spawns processes. It takes a plain `EnvironmentSpec` interface declared in that file, *not* the recipe's type. 0132 §5 says *"The subsystem is `@lingtai/verify`, and it does not know Lingtai"*, and #1648's conductor plugin will call the same module. The zod output should be structurally assignable to `EnvironmentSpec`. Keep it that way so that no import is added in either direction.

The module has one scoped Effect, `startEnvironment(spec, { keep, signal })`. It runs these steps in order:

- **Port:** it listens on `127.0.0.1:0`, reads the port and closes.
- **`{tmp}`:** it creates `{tmp}` with `mkdtemp`.
- **Expansion:** it expands `{tmp}` and `{port}` in `env` values, `setup`, `start` and `ready`. It doesn't touch `workdir` or `seed`, which are paths, and it doesn't touch any other `{…}`, which is shell text.
- **Environment variables:** it builds the process environment as `runnableEnv(expandedEnv)` (`agent-env/src/index.ts:148`). That gives `PATH HOME TMPDIR LANG USER LOGNAME` plus the declared values, and never the conductor's own `process.env`. That is 022's `env -i` (`env.sh:11`).
- **`setup`:** it runs `setup` to completion.
- **`start`:** it spawns `start` with `detached: true`, so the process has a group of its own to kill.
- **`ready`:** it polls `ready` every 500 ms. Any HTTP response counts as an answer, as with 022's `curl -s -o /dev/null` (`env.sh:14`). A refused connection means keep waiting. If `start`'s process exits during the wait, the wait ends at once and does not run to the timeout. That case is also the "lost the port race" edge, and it is not retried.
- **Result:** it returns `{ base, seed, tmp }` together with the stop as the scope's finalizer. **`base` is the origin of the expanded `ready` URL.** The ticket's shape has no `base` field, and `ready` is the only URL the environment names.

Write all of this as `Effect.gen`/`Effect.callback`, with no `async`. `effect-ratchet.baseline.json` must not move.

**3. `apps/cli/src/verify.ts` and `cli.ts:1556`.** Add `--env <name>`, `--project <p>` and `--keep`.

- **Flags:** exactly one of `--base` or `--env` is allowed; both or neither is a usage refusal with exit 2. `--seed` is allowed only with `--base`, because an environment brings its own seed. `--base` never reads a recipe.
- **Recipe:** `--env` resolves the machine's recipe. Pick the project with `chooseProject` (`pr.ts:392`) and resolve it with `resolveLocalRecipeEffect` (`packages/project/src/local.ts:73`). A failure prints the resolve error and exits 2.
- **`workdir`:** resolve it against the current checkout's top level.
- **Logs:** when the environment fails, print `environment failure: <step> — ` and the last ~40 lines of that step's output, then exit 2. The output is kept in memory, and the whole log is also written to `<outDir>/environment.log`. It can't go only to `{tmp}`, because `{tmp}` is removed at stop.
- **Help text:** update `commands.ts:778-796` and `doc/reference.md`. Add a `### where a script runs — verify, the recipe's` section next to the `sandbox` one (`reference.md:306`).

## The decision that isn't obvious: what "stopped on every exit" rests on

Install the SIGINT listener **before** the environment starts. Today it is registered after `launchBrowser` (`verify.ts:194-199`). Before that point, Ctrl+C takes Node's default action and kills the CLI, and a `detached` group outlives it.

Ordinary paths are covered by `Effect.scoped`. That includes a red result, an interruption, a typed failure and a defect: each one closes the scope, and the scope's finalizer stops the group. The `ready` wait and `setup` take the same `AbortSignal` that `runScript` takes.

A hard exit doesn't close the scope. `entry.ts:34` calls `process.exit(code)` when the close budget runs out, so register `process.on('exit', …)` as well, and have it `process.kill(-pgid, 'SIGKILL')` synchronously. A `SIGKILL` of the CLI itself can't be covered. Say so in the help text.

Stop runs in this order:

1. `SIGTERM` to `-pgid`.
2. Wait up to 5 s, then `SIGKILL`.
3. Check two things:
   - Any group members still alive: print `pid` plus the command from `ps -o pid=,command= -g`.
   - Whether `{port}` can be bound again. If it can't, something escaped the group (`setsid`). Print `port N still held after stop`, with the owner from `lsof -ti :N` when that command exists.
4. Remove `{tmp}` unless `--keep` was given. With `--keep`, print its path.

## What checks it, and what can't be checked before the merge

- **Unit** (`packages/recipe/unit/verify-block.test.ts`): one test per refusal:
  - `runs-on`, and `run`
  - a `scripts` with no `{{issue}}`, an absolute path, a `..` and an empty segment, for each of `scripts`, `example`, `workdir` and `seed`
  - an `env` value holding `$LINGTAI_DATABASE_URL`
  - an `env` key `LINGTAI_HOME` that *resolves*

  The same file also asserts that `hashRecipe` of a recipe without the block equals its hash before the change. Pin that with one literal hash taken from an existing fixture, and that `verifyOf`'s defaults are applied.
- **Unit** (`packages/verify/unit/environment.test.ts`): only the pure part, meaning expansion, base taken from `ready`, and the tail buffer. Spawning a process is integration under 0060 §1.
- **Unit** (`apps/cli/unit/verify-env.test.ts`): give `verifyRun` an environment port (`start: Effect<{base, seed}, EnvironmentFailed, Scope>`), so that a fake can record its stop. Assert that stop ran:
  - when the script fails to parse
  - when Chromium is missing
  - when the run is interrupted
  - when a defect is thrown
  - when the result is red

  Also assert exit 2 on `EnvironmentFailed`, and the flag refusals. **This is the unit-level claim that stands in for "stopped on every exit".**
- **Integration** (`packages/verify/integration/environment.test.ts`, the one file `Done when` asks for). Run it with `pnpm vitest run --project integration packages/verify/integration/environment.test.ts`. The cases:
  - `start: node -e '<http server on $PORT>'`, plus a backgrounded `sleep` grandchild to prove the group kill. A script of only `do: open /` needs no model.
  - Skip with `skipIf(!chromiumInstalled)`, as `static-page.test.ts:21` does.
  - Bind the port afterwards to prove it is free.
  - A `start` that exits 1 gives an environment failure with that output's tail.

  The rest of the integration half is not run.

## Left alone

`commandSeed` keeps inheriting `process.env` on the `--base` path (`verify.ts:56`). Only the `--env` path gets the environment's `cwd` and `env`. Change the function to take them as optional arguments, and don't change what `--base` does.

The `verify: <name>` cross-check in `.superRefine` is #1648's.
