# Design: #1696, a clean start for every use case

## Before you start: the base branch

This worktree's `HEAD` already has #1695: `{run:dir}`, named ports and `placeholders.ts`. Local `main` (`93433af5b`) does not have it. `git diff --stat HEAD main -- packages/verify` shows `placeholders.ts`, `seeds.ts` and `seed-loop.ts` as deleted on `main`, and `git merge-base --is-ancestor main HEAD` says no. If you rebase this work onto `main` as it stands, the code it builds on is gone.

The person's answer was "limit it to #1696". Do that by making your commits touch only the files listed below. Work from `HEAD`, and say in the PR that the rebase onto `main` waits until #1695 is on `main`. Don't drop #1695 to make the diff smaller.

The ADR text the ticket quotes is on `main` (`main:doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:101-108`). It is not in this tree's `0132-a-ticket-is-accepted-by-a-script-written-from-it.md`. Leave the ADR alone: the ticket gives docs to the documentation ticket. Nothing below contradicts §6 as `main` words it.

## Where it goes

**1. Schema.** In `packages/recipe/src/verify-block.ts:50-61`, add `reset: z.string().optional()` and `clean: z.string().optional()`. Push both into the placeholder `texts` list at `:121-127`, the same way `setup` is, so an undeclared `{port:x}` is refused at resolve. `EnvironmentSpec` (`packages/verify/src/environment.ts:33-46`) gets the same two optional fields. `RecordedEnvironment` needs nothing more: older recorded blocks don't have the keys, and the fields are optional.

**2. `clean` is a finalizer inside `startEnvironment`, and its position matters.** Finalizers run in reverse order of registration. Today the order is:

- `releasePorts` (`:507`)
- the `{run:dir}` removal (`:508-515`)
- the `start` child's `stopGroup` (`:581-588`)

Register `clean` right after the `{run:dir}` `acquireRelease` and before `setup` runs. On close it then runs:

- after `start` is stopped (the ADR says "after `start` is stopped"),
- while `{run:dir}` still exists, so the expanded `{run:dir}` means something,
- even when `setup`, `start` or `ready` fails partway ("on a failure too").

Run it with `runStep('clean', expand(spec.clean, vars), where, timeoutMs, …)`. Pass it a copy of `options` without `signal`. An interruption has already aborted that signal, and `clean` should still run to its timeout rather than be killed with the run. Catch the failure, `note(\`clean failed: ${message}\`)` it, and never fail the finalizer.

**3. `reset` is handed out on `RunningEnvironment`** (`:83-94`) as `reset: Effect<void, EnvironmentFailed> | null`. It is a closure over the same `vars`, `where`, `timeoutMs` and `options` that `setup` uses at `:521`. Only this function holds those values, which is why the closure lives here. Because it goes through `runStep`, it is recorded through `onSpawning`/`onGroup` the way `setup` is, and #1648's `reconcile` can kill it.

**4. Stopping on purpose must not count as dying.** This is the trap. `start`'s `exit` listener calls `options.onExit` whenever `handedOver` is true (`:568-572`). `verify-machine.ts:263-266` turns that into `died = failure; abort.abort()`.

Today that is harmless: the stop happens at scope close, after `died` has been read at `verify-machine.ts:509`. A restart between cases stops `start` in the middle of the run. That would abort every later case and report the restart as "the application ended under the run".

Fix it in the child's release at `:581`: set a `stopping` flag (or set `handedOver = false`) before `stopGroup`, and have the `exit`/`error` listeners skip `onExit` when the flag is set.

**5. Between cases, the loop asks the machine.** Add an optional `between?: (next: number) => Effect<{ base: string; seed?: Seed }, EnvironmentFailed>` to `RunDeps` (`packages/verify/src/run.ts:75-89`). `runScript` calls it before case `i > 0`, after the abort check at `:562`.

`base` and `seed` become per-case values in place of `deps.base` and `deps.seed`. `deps.base` is read at `:321`, `:330` and `:631`; thread the current value through `runSteps`.

When `between` returns a new base, reset `state.reached = false`. `unreachable` is decided only while `!state.reached` (`:328`). Without the reset, a restarted board that never answers is read as one broken step instead of "the application was not reachable".

When `between` fails, add a `RunEnd` of `'environment'` that carries the failure. Write no results for the cases after it. An environment failure at the start writes none either: `verify-machine.ts:283-287` returns before any `write`. The machine maps it to `environmentFailed(failureSaid(f), reads)`. `reads` already holds the finished cases, which is the "keeps the finished cases' results" requirement (`completed`, `verify-machine.ts:115-119`).

**6. The machine owns the environment instance and its lifetime.** In `verify-machine.ts`:

- Pull the `startEnvironment` call (`:253-288`) into a function that opens a child scope (`Scope.make` / `Scope.close` in the repo's effect `^4.1.2`, `packages/verify/package.json:22`) and returns the instance with its closer. The `onSpawning`/`onGroup`/`onGroupGone` hooks are shared, so every instance's groups land in the same `groupsDirOf(request.runDir)`. `envLog` is also shared, so `environment.log` holds every instance, one after another.
- `between(next)`:
  - If `instance.reset` is not null, run it.
    - If it fails with `interrupted`, that is an interruption, not a fallback.
    - On any other failure, `envLog.push(\`reset failed (${message}); restarting the environment\`)` and fall through to a restart.
  - Restart: close the old instance's scope first (stop, `clean`, remove `{run:dir}`, free ports), then start a new one. Stopping first is what lets a numbered port be tried first again, as #1695 does. Starting before stopping would find the old instance holding the port.
  - A start that fails here is returned as the failure.
- **Everything built from `environment` once must be rebuilt per instance:**
  - the seed `vars` (`:421-424`)
  - the seed shell `inner` (`:452-468`). `makeSeedShell` writes `{run:dir}` and the ports into the sandbox settings (`apps/cli/src/seed-shell.ts:53-67`), so a shell kept from the first instance can still write to the old, deleted dir and cannot write to the new one. Set `inner = null` on restart.
  - `makeSeedPort`
  - `died`
  - the final `unreachable` message's `environment.base` (`:525`)

  The model chats, `results` and `write` don't depend on the instance and stay as they are.

## Decision: `clean` runs once per environment instance, not once per run

The ticket and the ADR both say `clean` runs "once". With a `reset`, there is one instance, so that holds as written. Without one, each restart builds a new instance with new ports. The design doc's own example is `clean: dropdb app_{port:app}` (`main:doc/design/zh/e2e-acceptance.md:511-520`). A `clean` run only after the last case would drop only the last database and leak one per earlier case.

So `clean` belongs to the instance's scope, which is what the ticket's Fix row says ("in the scope's finalizer after `start` is stopped"). Say this in the PR.

## Evidence lives outside `{run:dir}` already

Results are under `claimDir(request.runDir, …)` (`verify-machine.ts:63-74`, `:175-176`). `{run:dir}` is a separate `mkdtemp` under `runDirParent(tmpdir())` (`environment.ts:510`). A restart's `rmSync` never reaches `allure-results/`. Keep it that way: don't move anything an earlier case wrote into `environment.dir`.

## `pnpm e2e:reset`

`e2e/env/init.ts` writes only `config.yml` (`:15-16`); the SQLite log is created when the board first opens it. The board opens the log once per process (`packages/event-store/src/choose.ts:132` → `openSqliteLog`, which sets `journal_mode = WAL`, `sqlite.ts:131-136`).

If `e2e:reset` unlinks the file, the running board keeps reading the old inode, and the reset only appears to work. Empty the rows in place instead: open the same path through `openSqliteLog`, then delete from every table listed in `sqlite_master` in one transaction, keeping the schema. Refuse a missing `LINGTAI_HOME` the way `init.ts:5-9` does.

Whether the board then shows an empty board without a restart is a runtime fact this note can't settle. It is settled by the second case in a two-case `lingtai verify run --env web`:

- a `check:` on the board page finds none of the first case's tickets, and
- the second instance's `environment.log` has no `[setup]` lines, because no restart happened.

If projections or snapshots cached in the board's process keep the old state visible, follow the ticket and leave `reset` out of the recipe.

## What checks it before the merge

- **Unit tests** in `apps/cli/unit/verify-machine.test.ts`, where `startEnvironment` is already injected (`:115-134`). A fake that counts starts and stops, and offers or withholds `reset`, covers:
  - one start with `reset`
  - N starts without it, each later case run against the new `base`
  - a failing `reset` leading to a restart, with the log line
  - a failing second start giving `EnvironmentFailed` with the earlier cases' `completed`
  - one case: no `reset` and no restart
  - a `stop` that doesn't abort the run, which is the claim behind section 4
- **`runScript`** in `packages/verify/unit/run.test.ts`: `between` is never called before case 0, and `reached` is reset.
- **Schema** tests for `reset`/`clean`, plus refusal of an undeclared port in them.
- **Integration only.** The real ordering of stop → `clean` → `rm {run:dir}`, and `clean` running after a `setup` that failed, needs spawned processes, so it lives only in `packages/verify/integration/environment.test.ts`. That suite is out of reach inside the pass. The unit stand-in is the fake's record of stop before `clean`; it relies on the finalizer registration order in section 2, which the reviewer reads in the code.

## Files

- `packages/recipe/src/verify-block.ts`
- `packages/verify/src/environment.ts`
- `packages/verify/src/run.ts`
- `apps/cli/src/verify-machine.ts`
- `e2e/env/reset.ts` and the `e2e:reset` line beside `package.json:24`
- the tests listed above

`effect-ratchet.baseline.json` must not rise. Write `between` and the instance helper as `Effect.gen`, not `async`.
