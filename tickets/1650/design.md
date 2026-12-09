# Design: #1650, serving a run's acceptance results on the board and removing them after thirty days

## What is on disk, which the ticket's wording doesn't match

These two points decide the URLs, so they come first.

- **Each verify round has its own directory.** `claimDir` makes `verify/<round>-<k>` with an exclusive `mkdir` (`apps/cli/src/verify-machine.ts:52-64`, *"The first of `<round>-1`, `<round>-2`, … that this call made"*). `prepareResultsDir` then makes `allure-results/` inside that directory (`verify-machine.ts:153-154`, `packages/verify/src/allure.ts:89-101`). So one run's tree is:
  - `runs/<project>/<runId>/verify/<round>-<k>/allure-results/…`
  - `runs/<project>/<runId>/verify/<round>-<k>/environment.log` (`verify-machine.ts:166`)
  - `runs/<project>/<runId>/verify/groups/*.json` (`packages/conductor/src/environment-groups.ts:40-41`)

  0132 §10 still says *"Each run writes `allure-results/` under `~/.lingtai/runs/<project>/<runId>/verify/`"*. The code is the truth. Updating that sentence is not this ticket's job.
- **No file on disk is called `trace.zip`.** `attach` writes every attachment as `` `${newId()}-attachment.${ext}` `` and keeps the human-readable name only inside `<uuid>-result.json` (`allure.ts:31-35`). The trace is `attach('trace.zip', …, 'zip')` (`allure.ts:76`). Screenshots are `<uuid>-attachment.png`. Verdicts and reasons are `<uuid>-attachment.txt` (`allure.ts:52-53`).

**Decision: the round is a path segment.** One run can have several rounds, and #1651 needs to link a specific one. Each `look:` evidence already carries its screenshot's absolute path, which contains `<round>-<k>` (`readOf`, `verify-machine.ts:67-80`). So #1651 can build the URL from data it already has, without the board listing anything.

## Routes (all in `apps/board`)

- **Files:** `src/app/api/verify/[runId]/[round]/[name]/route.ts` serves `…/verify/<round>/allure-results/<name>`.
- **Zip:** `src/app/api/verify/[runId]/[round]/allure-results.zip/route.ts`. It is a static sibling folder, and Next prefers a static segment over `[name]`.
- **Guards, in one pure module** (the `imageType` pattern, `apps/site/src/lib/doc-images.ts:1-12`):
  - `runId` must match `^pass-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`.
  - `round` must match `^\d+-\d+$`. This also keeps `groups/` unreachable.
  - `name` must match `^[A-Za-z0-9_-]+\.(png|zip|json)$`, mapped to `image/png`, `application/zip` and `application/json`.
  - **Never call `decodeURIComponent`.** Next has already decoded the parameter once. After that, `%2F` is `/` and `%252F` is `%2F`, and the regex refuses both. That is exactly why the ticket points away from `api/run/[runId]/route.ts:36`.
  - Every refusal returns the same `404 not found` as a missing file.
- **Finding the run.** The URL carries no project, so walk `runs/*/` the way `findRunLogEffect` does (`packages/conductor/src/run-log.ts:94-108`). Project names read from disk are trusted; nothing from the URL becomes a project name.
- **Symlinks.** `lstat` the final file and require `isFile()`. A symlink fails that check and gets 404. Do the same `lstat` / `isDirectory()` check on the round directory and on `allure-results/`.
- **Zip contents.** The zip reads no file names from the URL, so the `.png/.zip/.json` allow-list does not apply to its contents. It holds every regular file (by `lstat`) in `allure-results/`, including the `.txt` verdicts, because `npx allure open` needs them. Entries are flat names, matching *"entries are the `allure-results/` files"*. A file that disappears between `readdir` and read is skipped (the in-progress-run edge).
- **Zip writer.** Write a small pure STORE-only writer: no compression, CRC from `node:zlib`'s `crc32`, which exists on the Node ≥26 that `package.json` requires. The board has no zip dependency, and PNGs and traces are already compressed. Put it in `src/lib/` and unit-test it by reading back its own central directory.
- **Making it testable as a unit.** Every IO call in a route goes through an injected `{ readdir, lstat, readFile }`, with `home` from `stateDir()` (`apps/board/src/lib/home.ts:10-12`). The Done-when route tests then run on a fake, under `apps/board/unit/`. A real temporary directory would make them integration tests (0060 §1), and nothing could run them inside the pass.

## `/trace/`: two traps the ticket doesn't name

1. **The board cannot resolve `playwright-core` today.** It is not in `apps/board/package.json`'s dependencies, and the root has only `playwright` (a devDependency, `package.json:45`). pnpm never hoisted `playwright-core` to the root `node_modules`. So `require.resolve('playwright-core/package.json')` from the board throws every time, and `/trace/` would always 404.
   - **Fix:** add `"playwright-core": "1.65.2"` to the board's `dependencies`. It is exactly the version `playwright` already pins (`pnpm-workspace.yaml:20`), so no second copy appears in the store.
   - **Resolve at request time** with `createRequire(import.meta.url).resolve('playwright-core/package.json')`. Add `'playwright-core'` to `serverExternalPackages` in `next.config.ts` so Turbopack doesn't rewrite the resolve into a module id. Check it by hand in `next dev`: the resolved path must sit under `node_modules`.
   - **The standalone build** (`output: 'standalone'`, `next.config.ts:30`) copies only traced files. It may ship `package.json` without `lib/vite/traceViewer/`. So *not installed* means "resolve fails **or** `index.html` is absent", and both give the 404 with the sentence. The CLI bundle already keeps Playwright out (`apps/release/src/build.ts:183-186`).
   - **Not verifiable before the merge:** what the standalone output actually contains is only seen by `apps/release/integration/build.test.ts`.
2. **The trailing slash.** The viewer's `index.html` loads everything through relative URLs (`./index.DamrDeOs.js`, `./assets/…`), and its bundle calls `` serviceWorker.register(`sw.bundle.js`) `` (`lib/vite/traceViewer/index.DamrDeOs.js`). `next.config.ts` sets no `trailingSlash`, so Next answers `/trace/` with a 308 to `/trace`. A page at `/trace` resolves `./x` to `/x`, and a worker registered with scope `/trace/` does not control the page `/trace`.
   - **Do not set `skipTrailingSlashRedirect`.** It would change the redirect for every board page.
   - **Instead, serve the page at `/trace/index.html`.** That is the address Playwright's own HTML report uses; the page itself checks `pathname.endsWith('/trace/index.html')`. Use one route, `src/app/trace/[[...path]]/route.ts`:
     - An empty path (`/trace`, reached from `/trace/` via Next's 308, which keeps the query) answers **307** to `/trace/index.html` with the same query string. So `/trace/?trace=<url>` from Done-when still opens the viewer.
     - Any other path is served **only if it is in a listing** of the viewer directory and its `assets/`, built once per process. Being on the list is the traversal guard.
     - Types: `.html .js .css .svg .ttf .webmanifest`; anything else is 404.
     - Send `cache-control: no-cache`, so a `playwright-core` upgrade is not hidden behind a stale `sw.bundle.js`.

## Reconcile (`packages/daemon/src/reconcile.ts`)

- **New `findOldVerifyDirsEffect`,** modelled on `findOrphanClaudeDirsEffect` (`reconcile.ts:1004-1062`). It walks `runs/<project>/<runId>/verify`, takes the newest `mtime` of every entry (using `lstat`, never following links, the directory itself included), and pushes a `Finding` with `action: options.dryRun ? 'reported' : 'removed'` and `path` set to the `verify/` directory.
  - Do **not** set `once`. A removal that fails must come back on the next start.
  - Add the call to `scanned` (`reconcile.ts:1076-1082`) and to doctor's `Effect.all` (`apps/cli/src/doctor.ts:1938-1942`).
- **Deletion is already right.** The loop calls `removeOne` (`reconcile.ts:1118-1124`), which is an uninterruptible `fs.rm(path, { recursive: true, force: true })`. On failure it sets `f.action = 'reported'` and appends *"(could not remove: …)"* to `actual` (`reconcile.ts:973-990`). That is the ticket's "reported and left", and nothing goes between the check and the `rm`.
  - **What settles it in the log:** the `Reconciled` event on `CONTROL_STREAM`, `data.findings[].action` and `.actual` (`reconcile.ts:1128-1141`).
- **Seams for the unit test.** Add `lstat` to a filesystem interface beside `ClaudeDirFs` (`reconcile.ts:330-334`; its own `VerifyDirFs`, or extend the existing one), and add `now?: () => number` to `ReconcileOptions`. The 31-day and 29-day test is then a unit test on a fake tree, like `packages/daemon/unit/reconcile-claude-dirs.test.ts`.
  - **Ratchet:** the fake's methods return promises, and the implementation stays `Effect.gen`. `packages/daemon` is held by `effect-ratchet.baseline.json`, so add no `async` function. Board routes are not in the baseline.
- **Doctor.** `orphansRow` prints `f.stream` for repairable findings (`doctor.ts:2052-2054`). Set `stream` to the run id. To meet *"lists the directories it would remove"*, give old `verify/` findings their own clause that prints `f.path`.
- **When it runs.** Reconcile runs when a conductor starts, so "older than thirty days" is checked at each daemon start, not daily. That is the existing cadence for every orphan; adding a timer is not this ticket's job.

## What stands in for the checks that can't run in the pass

| Claim | Check |
|---|---|
| Route guards and types | Unit tests on the guard module and on each handler with a fake filesystem |
| Zip entries | Unit test reading back the writer's central directory |
| 31-day directory removed, 29-day kept | Unit test of `findOldVerifyDirsEffect` with an injected `now` |
| The viewer opens a trace | The operator, by hand |
| The standalone build's contents | Only after the merge (`apps/release/integration/build.test.ts`) |
