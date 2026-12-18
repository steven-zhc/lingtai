The worktree was left unchanged. Design note below:

---

# #1839: the shape

## Where the seed gets in: through the environment port, which already knows the recipe

`verifyRun` never sees `RecipeFacts`. It only gets an `EnvironmentPort` (`apps/cli/src/verify.ts:355–361`). Today that is the closure `environmentFromRecipe` returns (`verify.ts:235`), or a test's fake through `VerifyRunParts.environment` (`apps/cli/src/verify-run.ts:43`). The closure is the only place that holds the four things `seedPortOver` needs and `verifyRun` lacks: `facts.root`, `facts.seeds`, `facts.seedModel` and `spec.timeout`. It also holds the whole `RunningEnvironment` before `verify.ts:243` cuts it down.

So **`StartedEnvironment` (`verify.ts:164`) gains two optional fields**, and `verifyRun` gains no recipe parameter:

- `dir?: string`, the instance's `{run:dir}`, used to remove `cookies.txt` after a reset (see below).
- `seed?: (run: SeedRun) => Seed`. `SeedRun` is the run-level half of `SeedPortDeps` (`apps/cli/src/seed-port.ts:31–48`): `model`, `spent`, `signal`, `runStamp`, `logDir`, `onShellDown`, `onLogLost`. `environmentFromRecipe`'s closure fills in the other half from `facts`, `spec` and the unreduced `RunningEnvironment`, then calls `seedPortOver`. Put that body in a small exported function (say `seedOverRecipe(facts, timeout, environment, injected?)`) so a unit test can call it with a fake `seedFiles`, which `seedPortOver` already accepts (`seed-port.ts:53`).

Change `verify.ts:243` to keep `dir` and add `seed`, instead of mapping to `{ base, reset }`. A fake port that omits `seed` keeps today's behaviour, so every existing `verify-env` and `verify-run` fake still compiles.

`hooks` is `{ signal }` and nothing else, as `seed run` does it, with its comment (`apps/cli/src/verify-seed.ts:697`): *"No group hooks: there is no daemon to reconcile after a SIGKILL"*. Copy no `parts.seedShell` or `sandboxHere` plumbing into `verifyRun`. A test injects through its own fake `seed` closure, or through `seedOverRecipe`'s `injected`.

## `enterEnvironment` builds one port per instance

`enterEnvironment` (`verify.ts:263`) owns `open` and `between`, so it is the one place that knows when an instance is new. It takes the `SeedRun` and applies `started.seed?.(…)` every time `open` succeeds. It returns `{ base, seed?, between }`, and `between` answers `{ base, seed? }`, the shape `RunDeps.between` already allows (`packages/verify/src/run.ts:107`). The runner swaps the seed in at `run.ts:721–726`.

Copy three things from the machine:

- **A stamp per instance.** The first instance uses `stamp`, each later one uses `` `${stamp}-${n}` ``. `verify-machine.ts:453–460` says why: *"A seed port counts its own calls from 1 … the call id is also a Claude session id, and two instances must not share one."*
- **A reset keeps the port, and removes `cookies.txt`.** On a successful `current.reset`, `rm(join(dir, 'cookies.txt'), { force: true })`. If that fails, log it to `envLog` and fall through to a restart, as `verify-machine.ts:524–536` does: *"The reset keeps this instance's directory: a cookie file left by the last case would sign the next in."* Return the same `seed`.
- **A restart builds a new port** over the new instance, after the old scope is closed (`verify.ts:327–329`).

**Order inside `verifyRun`:** the model is built today *after* `enterEnvironment` (`verify.ts:470–481` against `:483–519`). Move `byModel`, `latencies`, `stamp`, both runtimes, the `prepare`s and `model` above `enterEnvironment`. None of them makes a model call; the first call is `translateMissing` (`verify.ts:521`), which stays where it is, so an environment that fails to start still spends nothing. Do **not** move the translation above the start.

## `--base`: a port that refuses, not an absent one

The ticket says *"keep `deps.seed` absent and change the message"*. That cannot be built as written: an absent port is answered at `run.ts:376` with the literal `broken('no seed declared')`. Changing that line is Out of scope (*"the runner's `given:` handling"*), and `packages/verify/unit/run.test.ts:166` pins it and stays.

So under `--base`, pass a constant `Seed` that fails with `SeedFailed` (`packages/verify/src/ports.ts:16`). The runner already turns any failure other than `SeedNotTaken` into `broken(message)` (`run.ts:379–382`): *"a seed that was not tried is broken (#1699)"*. No real port is built, no seed shell starts and no model is asked, which is what "absent" was protecting. There is no `between` under `--base`, so the constant holds for every case. The message names `--env <name>` and `lingtai seed run` (usage at `commands.ts:650`). It says that Lingtai did not start the application at `--base`, so there is no `{run:dir}` for a seed to run in and no way to know whose data it would write. It never contains *no seed declared*.

## Spend: pass the same `spent`, and do not copy `unmade`

Give the seed port the same `model` and the same `spent` closure that `runCases` gets (`verify.ts:590–599`). There is no double count here, for this reason:

- `seed run` needs `unmade` only because its `watched` model tallies **at `ask`** (`verify-seed.ts:672`: *"Taken first: an abort interrupts the runner ahead of its own `spent`"*), so `spent` must skip what `ask` already counted.
- `verify run` tallies **only in `spent`**, and the seed loop's contract is *"Every `ask` is followed by exactly one `spent`"* (`packages/verify/src/seed-loop.ts:7`).

So every seed call lands once in `byModel`, under its own model name (`facts.seedModel`), and `spendLine` prints it. The leftover gap is a call that an abort interrupts between `ask` and `spent`. It goes uncounted, as each of `verify run`'s own `do:`/`check:` calls does today. Say so in a comment and leave it; closing it means changing `verify run`'s whole tally, which is not this ticket.

## Failures, exit codes, and the end of the run

- `onShellDown` and `onLogLost` each record the first message (`??=`) and `abort.abort()`, as `verify-seed.ts:698–705` does. Check them next to `gone` (`verify.ts:621–634`), **before** `exitCodeOf`, which would otherwise answer 130 for the aborted run (`run.ts:810`). Each prints its reason in `seed run`'s wording (`verify-seed.ts:768–776`) and returns 2.
- `logDir` is `outDir`, beside `environment.log`, for the same reason as that log (`verify.ts:260`: *"because `{run:dir}` is removed at stop"*). Print `seeds.log: <outDir>/seeds.log` beside `results:` once at least one port was built, as `seed run` does at `verify-seed.ts:827`.
- `--here` and the worktree need no code. The closure's `root` is already `at ?? git rev-parse --show-toplevel` (`verify.ts:200–205`), and `verify-run.ts:174` passes the worktree path as `at`.
- No default branch for seeds. `facts.seeds` is always a string (`verify.ts:188`, from `settings.ts:217`), so leave out the machine's `seedsPath === undefined` branch (`verify-machine.ts:459`).

## Tests: where each Done-when line is pinned, and what is not

`verifyRun` cannot be driven end to end in the unit half. It launches Chromium itself (`verify.ts:466`), and `verify-run.test.ts:3` says *"The run itself stops at the browser, which is not installed here"*. Do not add a browser/runtime seam to `verifyRun` for this ticket. Pin each claim one layer down:

- **Seed runs, carries its note and cookies:** compose `enterEnvironment` (fake port whose `seed` returns a fake `Seed` with a note and a cookie) with `runCases` and `run.test.ts`'s fake browser. Assert the step's note and the cookie added.
- **Port count:** `enterEnvironment` with a fake port that counts its `seed` calls. With no `reset`, two cases build 2 ports, and the second carries the `-1` stamp. With a `reset` that succeeds, they build 1.
- **Unknown seed, recipe without `verify.seeds`:** take `seeds` from `verifyOf` of a recipe with no `seeds` key (so `e2e/seeds`, `verify-block.ts:22`). Call `seedOverRecipe` with a fake `seedFiles` that holds no such seed and assert *no seed named "<x>" under verify.seeds* (`seed-loop.ts:326`). The seed loop appends to `seeds.log` before that check (`seed-loop.ts:318`), so `logDir` must exist. `verify-seed.test.ts:70` and `verify-machine.test.ts:71` already use `mkdtemp` in `unit/`.
- **`--base`:** test the refusing constant directly, including that its message has no *no seed declared*.
- **Not reached by any unit test:** the two lines in `verifyRun` that hand `started.seed` (or the refusing constant) to `runCases`, and the exit-2 ordering. These lines are short enough to check in review, and nothing else covers them before the merge.

The help sentence at `commands.ts:631` gets its new wording, then `pnpm docs:cli` regenerates `doc/cli.md` and `doc/cli.json` for `cli-doc.test.ts`. Remove the `--base` line's implicit claim, and leave `acceptance-guide.md:179` alone (Out of scope).

No ADR is contradicted. The 2026-12-14 rule that `verify` and `seed` each run on their own is kept: `@lingtai/verify` gains no import, and `seedPortOver` is unchanged.
