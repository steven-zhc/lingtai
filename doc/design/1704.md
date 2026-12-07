# #1704 design: `lingtai verify seed`

## Where it goes

- **A new file, `apps/cli/src/verify-seed.ts`.** It exports `verifySeed(options, world, parts)`. `cli.ts` imports it lazily through a new `Runners.verifySeed` entry, the same way `verify` is loaded at `apps/cli/src/cli.ts:652-656`.
- **The command.** Add `verifySeedCommand = Command.make('seed', { sentence: Argument.String('sentence'), name, env, project, keep, noColor })` beside `verifyRunCommand` (`cli.ts:1563-1589`). Add it to `Command.withSubcommands([verifyRunCommand, verifySeedCommand])` at `cli.ts:1596`. The sentence is required even with `--name`, because the seed loop is always given a sentence (`seedPrompt`, `packages/verify/src/seed-loop.ts:106`: *"The state this test needs: …"*).
- **Help.** Add usage lines to the `verify` entry in `apps/cli/src/commands.ts:773-813`. That entry still describes `--seed <command>`, but the code refuses it (`verify.ts:282-285`, *"--seed is gone"*). Correct those lines in the same edit, because `--help` is part of this ticket's Done when.

## The decision the ticket does not make: compose from `verify-machine.ts`, not `verify.ts`

The ticket says to put this "beside `verify run`". But `verify run`'s CLI composition (`apps/cli/src/verify.ts`) cannot run a seed at all:
- Its `runScript` call at `verify.ts:393-415` passes no `seed:` port.
- A `given:` there is answered `broken('no seed declared')` (`packages/verify/src/run.ts:340`).

The only seed runner that #1698 and #1699 built is inside `makeVerifyMachine`: `seedOf` at `apps/cli/src/verify-machine.ts:443-546`. It contains:
- the srt shell, built lazily after `sandboxHere`;
- `seeds.log`, where a write that fails aborts the run;
- `readRunFile` for `cookies.txt`, where ENOENT means no cookies;
- the per-instance stamp and the timeout taken from the definition.

Each of those was a fix round (`947ec808e`, `923b49556`, `00f7ba00d`).

**Extract that builder rather than copying it.** Move it into `apps/cli/src/seed-port.ts` as something like `seedPortOver({ environment, root, seedsPath, seedModel, timeout, logDir, model, spent, signal, hooks, parts, onShellDown, onLogLost })`. `verify-machine.ts` then calls it where `seedOf` is today, passing its own closures (`sandboxDown`, `seedLogLost`, `unrecorded`). `verify seed` calls it with its own.
- `apps/cli/unit/verify-machine.test.ts` must stay green unchanged. That suite is what proves the extraction moved code without changing behaviour.
- The group hooks are the daemon's: `recordGroup` goes to `groupsDirOf(request.runDir)`, so a restart can reconcile after a `SIGKILL`. `verify seed` passes `{ signal }` and nothing else, exactly as `verify.ts:174-181` starts its environment with no group hooks. The help already says *"A SIGKILL of this command cannot be covered"* (`commands.ts:793-794`).

**Run the seed as a one-step use case through `runScript`, not by calling the port directly.** Build `{ name: <seed>, line: 0, steps: [{ kind: 'given', line: 1, seed, sentence }] }` (the step's shape is at `packages/verify/src/script.ts:11`) and hand it to `runScript` with the seed port. The reason is that "checks it took" has three forms, and only `runScript` does all of them:
- `taken-if:` and the last command's exit code are checked inside the port (`seed-loop.ts:221-252`).
- `taken-when:` is checked by `runScript` itself: it opens a page and makes a look call that is held to the seed's deadline and budget (`run.ts:349-381`).

Calling the port alone would silently pass every `taken-when:` seed. Going through `runScript` means `verify seed`'s verdict is the same one acceptance would reach.

This needs Chromium and the look runtime, wired as `verify.ts:344-389` does: `launchBrowser`, `prepare(chatId)`, `readerSettings(realResults)`. Put the browser in an inner `Effect.scoped` around the `runScript` call, so Chromium is closed before the wait rather than held open for the whole hold.

How to read the use case's outcome:
- **`passed`:** the seed took.
- **`failed`:** the seed did not take (`SeedNotTaken`, `run.ts:343`). Hold the application open; exit 1 after the stop.
- **`broken`:** the seed was not tried. Causes: an unknown or refused seed, the sandbox down, an interruption, `cookies.txt` unreadable, a `taken-when` that could not be checked. Print the message, stop, exit 2. Do not hold.

## Order

1. **Find the recipe.** Factor the project and recipe half of `environmentFromRecipe` (`verify.ts:155-182`) into a function that returns `{ project, root, environments, seeds, seedModel }` from `verifyOf` (`packages/recipe/src/settings.ts:208-222`), or a refusal string. `verify run --env` keeps its current behaviour on top of it.
2. **Choose the environment.**
   - `--env` given and unknown: refuse with the wording at `verify.ts:167-168`.
   - Absent, with exactly one environment: use it.
   - Absent, with zero or several: refuse naming them, exit 2.
   - `root` stays `git rev-parse --show-toplevel` (`verify.ts:171`). The seeds are read from the checkout: `resolve(root, seeds)`.
3. **Read the seeds** with `readSeeds` and `diskSeedFiles` (`packages/verify/src/seeds.ts:110`, `apps/cli/src/seed-shell.ts:98`). A list that cannot be read exits 2. `seeds.ts:7` says *"the list is never taken as empty because one read failed"*.
4. **Choose the seed, before anything is started.** "None fits starts nothing" requires this order, and it reverses the ticket's Fix line.
   - **With `--name`:** look the name up in `seeds`, then in `refused`. Unknown, or refused with its reason: exit 2, printing the names and each refusal.
   - **Without `--name`:** make one call to `seedModel` through `runtimeModel` (`verify.ts:76`), using its own `prepare` directory. The prompt lists each accepted seed's `name`, `description` and `params`, in the same per-seed form as `seedsSection` (`packages/actions/src/acceptance-action.ts:119-127`). That function is private and its text is addressed to a case writer, so write a small pure `chooserPrompt` in `verify-seed.ts` and test it as a pure function. Schema: `{ fits: boolean, name: string, reason: string }`.
     - A name that is not in `seeds` is a refusal: exit 2, naming the list. Do not retry.
     - `fits: false` prints the reason and the list, then exits 2.
     - An unavailable model (`unavailableOf`, `verify-machine.ts:101-106`) prints the failure and exits 2, with nothing started.
     - That call is the only model probe here. `--name` skips it, so with `--name` an outage surfaces on the first seed turn instead (see below).
5. **Make a working directory** with `mkdtemp(lingtai-verify-seed-)`. It holds `seeds.log`, `environment.log` and `allure-results/`. Print its path. It is not `{run:dir}`, so it outlives the stop, as `verify run`'s `outDir` does (`verify.ts:313-315`).
6. **Install the signal handlers before the environment starts**, copying `verify.ts:322-337`.
7. **Start the environment** with `startEnvironment(spec, { cwd, root, keep, signal, log, onExit })` in a scope of its own, as `enterEnvironment` does (`verify.ts:201-242`). Its release already stops the process, runs `clean` (`packages/verify/src/environment.ts:531-542`) and removes `{run:dir}` unless `keep` is set (`environment.ts:516-522`). `verify seed` adds nothing to that.
8. **Run the seed** through `runScript`, then print the verdict, the `open` address (`RunningEnvironment.base`, `environment.ts:87`) and the cookies line.
9. **Wait** for an abort or for `onExit`. Then close the scope, print the spend, and exit.

## What is printed while the seed runs

Show the tail of each command by **wrapping the `SeedShell`**, not by parsing what `log` writes. The wrapper knows the command, every `onOutput` chunk and the exit (`seed-loop.ts:48-51`). It prints `$ <command>` up front, then the last ~10 lines and the exit code when the command ends. `taken-if:` goes through the same shell (`seed-loop.ts:226-234`), so its output comes out the same way. `seeds.log` keeps the full output, as before.

The cookies line:
- Print it only if `{run:dir}/cookies.txt` exists when the seed took. The directory is `RunningEnvironment.dir`.
- Write `<work>/storage-state.json` from `parseCookies` (`packages/verify/src/cookies.ts:11`), adding `sameSite: 'Lax'`, and print `npx playwright open --load-storage <that> <address>`. This tells the person how to open a browser that carries the seed's cookies. Lingtai does not open one, which the ticket leaves out of scope.
- `cookies.ts:5` notes that domains are not rewritten, so the address must match the cookie's host.

## Edges the ticket leaves to the design

- **A model outage during the seed.** Inside the loop, a `null` answer is `didNotTake` (`seed-loop.ts:203-207`). Left alone, that would hold the application open and exit 1 as "not taken". Wrap the model the way `watched` does (`verify-machine.ts:401-433`): when `unavailableOf` is non-null, record it and `abort`. The loop then refuses with `interrupted` (`seed-loop.ts:201`), the outcome is `broken`, and the run prints *the model did not answer: …*, stops, and exits 2. There is no lock check here, because there is no project lock (ticket, Watch out).
- **The application dies during the hold.** `onExit` aborts the signal. Record why first, so the wait can tell this apart from a Ctrl+C. Print `environment failure: <step> — <message>` and the tail, as `verify.ts:438-442` does, then stop and exit 2.
- **Ctrl+C.**
  - Before the seed has finished: stop and exit 130, the number `enterEnvironment` uses (`verify.ts:241`).
  - During the hold: stop, then exit 0 if the seed took or 1 if it did not.
  - A second Ctrl+C reaches the same idempotent `abort` listener, which is how `verify run` behaves (`verify.ts:327`). The stop that is already running is not cut short.
- **`--keep` with `--name` or without** keeps `{run:dir}`. `startEnvironment` logs `kept <dir>` (`environment.ts:520`). Echo that line to the terminal.
- **Two of these at once, or beside a daemon.** Ports come from `takePorts` per instance (#1695). The chat directories and the work directory are unique per call. Nothing is shared and no lock is taken.
- **Spend.** The chooser call, every seed turn and the `taken-when` look all go into one `byModel` tally. Move the print at `verify.ts:420-427` into a small exported `spendLine` and call it from both commands. The ticket's `:512-520` refers to an older layout of that file. Nothing is appended to the log.
- **Cost to later tickets.** `lingtai verify seed new "…"` and `verify seed merge <name>` are already named in a printed instruction (`acceptance-action.ts:223`). Once they exist, a sentence in first position collides with those verbs. This ticket makes `seed` a leaf command. The later ticket should follow `withBacklogVerb` (`cli.ts:1759-1761`, applied at `:1776-1782`), which puts a verb in front of anything that is not one, rather than reshaping this command.

## Tests (unit, `apps/cli/unit/verify-seed.test.ts`)

`verifySeed` takes a `parts` object shaped like `MachineParts` (`verify-machine.ts:130-150`). The tests fake every member, as `verify-machine.test.ts:115-136` does:
- the recipe resolution;
- `startEnvironment`, faked as an Effect that adds a finalizer recording `stopped`;
- `launchBrowser`, with a fake `Browser`;
- the model;
- `seedShell`, `sandboxHere` and `seedFiles`;
- the wait, as an injected `AbortController` or an Effect that resolves.

The Done when's *"stops, runs `clean` and removes `{run:dir}`"* is checked at unit level as *the fake environment's release ran after the injected interrupt and before the exit code was returned*. That the real release runs `clean` and removes the directory belongs to `startEnvironment` and is already tested under #1696 (`228058fd0`). A real `{run:dir}` removed on Ctrl+C needs a process and the filesystem, which makes it integration and out of reach inside a pass.

Cases to cover:
- the reason is printed;
- `--name` makes no model call;
- *none fits* and an unknown chosen name start nothing (the fake start is never called) and exit 2;
- not taken holds the application, then exits 1;
- an outage stops without holding and exits 2;
- `--env` defaulting and refusal;
- `cli(['verify', '--help'])` lists `seed`.
