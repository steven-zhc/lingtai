# Design note: #1720, Chromium downloads into `~/.lingtai/browsers` on first need

## One seam in `packages/verify/src/playwright.ts`, and everything goes through `loadPlaywright`

`loadPlaywright` (`playwright.ts:92-98`) is already the one door every caller uses. Doctor uses it too: `doctor.ts:1474` `const pw = yield* verify.loadPlaywright`. The integration tests are the exception (see below). So the browsers path is set there, just before the `createRequire(import.meta.url)('playwright-core')` at `:93`. Timing matters because Playwright fixes the directory **when the module is evaluated, not when it is used**. `node_modules/.pnpm/playwright-core@1.65.2/node_modules/playwright-core/lib/coreBundle.js:34818-34831` computes `registryDirectory = (() => { … getFromENV("PLAYWRIGHT_BROWSERS_PATH") … })()` at load. Setting the variable after the first `require` does nothing for the rest of the process.

- Add a pure `browsersPath(env): { path: string; exported: boolean }`. It returns `env.PLAYWRIGHT_BROWSERS_PATH` if set, else `join(stateDir(env), 'browsers')`. `stateDir` is `packages/env/src/index.ts:1284-1286` (*"`LINGTAI_HOME` ?? `$HOME/.lingtai`"*). That makes `@lingtai/env` a new dependency of `packages/verify/package.json`, which today depends only on allure, effect, playwright-core and yaml.
- Make the loader `makeLoadPlaywright(env, req)` and export the real one as `loadPlaywright`. The unit test for *"set before the first load"* passes a fake `req` and asserts `env.PLAYWRIGHT_BROWSERS_PATH` is already set when `req` is called. That is the Done-when claim without loading Playwright.
- Leave the variable set in `process.env`; don't restore it after the load. The download child (below) and anything Lingtai spawns should read the same directory.

**The two integration tests bypass the door.** `packages/verify/integration/static-page.test.ts:20-21` and `environment.test.ts:29-30` do `await import('playwright-core')` and read `executablePath()` at the top of the file. That freezes the registry at Playwright's default cache for the whole vitest worker, and `launchBrowser` then shares the cached module. Change both to get the module through `loadPlaywright` and to ask the new `installed` check, not `existsSync(executablePath())`.

## Use Playwright's installer through its exported `lib/coreBundle`, and check the markers rather than the executable

`playwright-core@1.65.2`'s `package.json` exports `"./lib/coreBundle"`, and that module exports `registry` (`coreBundle.js:78714`). From the registry namespace (`:34339-34351`) use `registry`, `registryDirectory` and `browserDirectoryToMarkerFilePath`. The seam is a small `ChromiumInstaller` with three members:

- `installed: Effect<boolean>`
- `install: Effect<void, Error>`
- `where: { path, revision, exported }`

The real installer wraps:

```ts
registry.install(registry.resolveBrowsers(['chromium'], {}), { gc: false })
```

`launchBrowser(installer = realInstaller, say = stderrLine)` uses the installer. Unit tests pass a fake, so no unit test downloads. Write this as an Effect around the library's promise; adding an `async` here would raise the ratchet.

What to install, and what counts as installed:

- **`resolveBrowsers(['chromium'])`, not only `findExecutable('chromium')`.** `chromium.launch()` is headless, and headless launches the *headless shell*, not the `chromium` that `executablePath()` names (`coreBundle.js:45216`: `return options.headless ? "chromium-headless-shell" : "chromium"`). `resolveBrowsers` adds `chromium-headless-shell` and `ffmpeg` (`:35564-35569`), the same set CI's `playwright install chromium` gets.
- **"Installed" means every resolved executable's `INSTALLATION_COMPLETE` marker exists.** Today `chromiumInstalled` checks `access(executablePath())` (`playwright.ts:103-107`), so a half-unpacked directory that already holds the binary counts as installed. The marker is what Playwright itself trusts: `downloadBrowserWithProgressBar` returns early only when `browserDirectoryToMarkerFilePath(browserDirectory)` exists (`:34077-34083`). Keep `chromiumInstalled`'s name and signature for doctor (`doctor.ts:1475`) and change its body. That covers *a download cut off halfway*: the marker is missing, so the next call installs again.
- **`gc: false`.** `registry.install` otherwise runs `_validateInstallationCache` (`:35257-35258`), which deletes revisions no live `.links` entry points at. The ticket says old revisions are left.
- **Restore `process.exitCode` after a failed install.** `downloadBrowserWithProgressBar` sets `process.exitCode = 1` in the calling process when it fails (`:34106-34107`). In the daemon that would quietly turn a later clean exit into 1. Save `exitCode` before the install and put it back in an `ensuring`.

A failed install becomes `ChromiumMissing`, with the installer's first error line and *"run `lingtai verify install`"*. Replace `INSTALL` (`playwright.ts:100`) and the launch error (`:125`) with that sentence. The `sudo npx playwright install-deps chromium` hint goes only on a launch failure whose message names a missing shared library (`error while loading shared libraries`).

## Two at once: Playwright already locks, and Lingtai adds an in-process single flight

`registry.install` takes `<registryDirectory>/__dirlock` before it touches anything (`coreBundle.js:35239-35254`). It retries *"20 times during 10 minutes with exponential back-off"*. Once the lock is held, the marker check at `:34077` turns the second caller's download into a no-op. That is the ticket's *"if the installer already locks its directory, say so with the line and use that"*: cite `:35239` in the comment and add no lock file of Lingtai's own. Across processes, that lock is the whole story.

Inside one process, wrap `install` in a memoised single flight, so concurrent callers share one in-flight install. Use an Effect `Deferred` or `Semaphore` held in the installer; don't add an `async` function. Two reasons:

- The Done-when test (*"two launches started together run the install once"*) can only see the fake installer, never Playwright's lock.
- In the daemon, two `verify:` actions would otherwise contend on `__dirlock`.

After the shared install, every caller re-reads `installed`.

## The trap the ticket does not name: in the binary, Playwright's download child is Lingtai

Playwright downloads in a forked child:

```js
childProcess3.fork(libPath("entry", "oopBrowserDownload.js"))
```

(`coreBundle.js:34116`). `fork` runs `process.execPath`. Inside the SEA that is the `lingtai` binary, as `doctor.ts:4262` already notes: *"`process.execPath` here is the lingtai binary, not a Node to probe"*. So from an installed binary the child would start Lingtai's CLI, `routeOf` (`entry.ts:21`) would treat the script path as an unknown command, and the download would fail every time. From a checkout it works, so only a binary user would ever see it.

The fix goes in `apps/cli/src/entry.ts`, before `routeOf`. The condition is all three of:

- `isSea()`;
- `process.send !== undefined`, meaning it was forked with IPC;
- `argv[0]` ends in `playwright-core/lib/entry/oopBrowserDownload.js`.

When it holds, run `createRequire(argv[0])(argv[0])` and nothing else. Inside a SEA only built-ins resolve through a plain `require`, which is why `createRequire` is needed (`playwright.ts:87-91`). Put the predicate in a pure function so a unit test holds it to those three conditions. Nothing before the merge can show the child works inside the SEA; the integration change below is the only witness.

## Lines, and where they go

`launchBrowser` takes `say: (line: string) => void` and calls it twice: the "before" line from the ticket (naming the path, and saying when it came from an exported `PLAYWRIGHT_BROWSERS_PATH`), and the "after" line with path and revision.

- **`verify run` (`apps/cli/src/verify.ts:385`) and `verify seed` (`verify-seed.ts:503`):** pass stderr.
- **The daemon:** the machine has no line to the run log today. `VerifyMachineRequest` (`packages/actions/src/verify-action.ts:94-114`) carries none. The action pipeline does have one: `ctx.log?.note(tag, …)` (`packages/actions/src/action.ts:1211`, `:1391`). Thread an optional `note?: (line: string) => void` through the per-action context (filled beside `looked` and `spentAt` at `action.ts:1271-1292`), then into `VerifyMachineRequest`, then into `parts.launchBrowser(say)` at `verify-machine.ts:249`. Also push the line into `envLog` (`:251`) so `environment.log` has it.

A failed install in the daemon needs no new path. The machine's `Effect.catchCause` already turns any launch failure into `environmentFailed("the verify machine failed: …")` (`verify-machine.ts:580-583`), which is the #1648 route to a person. The `ChromiumMissing` message is what that person reads, so it must contain `lingtai verify install`.

Playwright's own progress goes to **stdout**: `logPolitely` is `console.log` (`coreBundle.js:34153-34158`), and the forked child inherits stdio. That is fine for `verify install` and acceptable elsewhere. Don't try to silence it.

## `lingtai verify install`

Add `verifyInstallCommand` to `Command.withSubcommands([verifyRunCommand, verifySeedCommand, verifyInitCommand])` (`apps/cli/src/cli.ts:1710`). It runs `loadPlaywright`, then the same installer as `launchBrowser`.

- When `installed` is already true it does not download.
- Either way it prints `where.path`, the revision (`registry.findExecutable('chromium').revision`) and whether the path was exported, then exits 0.
- A failure exits 2 with the cause.

Then regenerate `doc/cli.md` with `pnpm docs:cli`.

## CI, and the one check that sees the binary

**`.github/workflows/integration.yml`:** set `PLAYWRIGHT_BROWSERS_PATH: ${{ runner.temp }}/browsers` at **job** level and keep `pnpm exec playwright install --with-deps chromium` (`:80`). The exported variable wins in every process, so the CLI step and the vitest run read one directory, and `--with-deps` keeps its sudo. Setting it only for the install step would leave the tests reading `~/.lingtai/browsers`.

**`apps/release/integration/build.test.ts:255-270` breaks.** That is #1719's test. It points `PLAYWRIGHT_BROWSERS_PATH` at an empty directory and expects *"Chromium is not installed"*. After this change `verify run` would start a 150 MB download there instead. Change it as follows:

- Add `PLAYWRIGHT_DOWNLOAD_HOST: 'http://127.0.0.1:9'`, which the installer honours, so the download fails fast.
- Assert the output names `lingtai verify install`.
- Assert it does **not** contain `unknownCommand`'s wording from `apps/cli/src/help.ts`. The forked child inherits stdio, so a fork that started Lingtai's CLI would print exactly that.

This is the only witness of the SEA fork, and it runs after the merge (803 s, out of reach in a pass). The unit claims standing in before the merge:

- the fork predicate;
- the env-before-require ordering;
- the fake-installer cases: missing installs once then launches, present never installs, failure gives `ChromiumMissing` with the cause and the command, and two together install once;
- `exitCode` restored after a failed fake install.

All of them go in `packages/verify/unit/` and `apps/cli/unit/`, green under `HOME=/nonexistent pnpm test`.

No ADR is contradicted. 0132 says only *"Playwright's bundled Chromium"* (`doc/decisions/0132-…:40`). *"Nothing downloads it unasked"* is a code comment (`playwright.ts:102`, and doctor's at `doctor.ts:1468`), and both change with the code.
