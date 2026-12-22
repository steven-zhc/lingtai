## Shape

There are two unrelated failures. Each gets its own commit, and neither touches `e2e/seeds`.

### 1. `static-page.test.ts`: the test is wrong, `run.ts` is right

On 2026-12-20, `f1daac2c8` (*verify: a case's open /path is on the application's origin, whatever path open: carries*) changed `resolveOpen`. `packages/verify/src/run.ts:246-259` now says:

> a path beginning with `/` is on the base's origin, whatever path the base carries.

The test was last touched on 2026-12-08 (`c346e5059`). It still passes `base: pathToFileURL(dir).href` (`static-page.test.ts:85` and `:119`) with `open /index.html` (`:23`). Against `file:///tmp/verify-static-X` that resolves to `file:///index.html`. `new URL(...).origin` is `"null"` for both URLs, so the origin check at `run.ts:256` lets it through. Chromium then answers `net::ERR_…`, and `run.ts:469-471` turns that into `base not reachable`. The sqlite annotation shows this directly. The postgres leg's `screenshot failed … (base not …` is the same broken `open`, wrapped by `run.ts:690-695`.

**Decision:** the test serves `dir` over HTTP instead of `file:`. Start a `node:http` server on `127.0.0.1:0` in `beforeAll`, serve the two files from `dir`, and close it in `afterAll`. Both tests use `http://127.0.0.1:<port>` as `base`, and `CASES` does not change. A real base is always HTTP, and on `file:` the origin rule has nothing to check. The other option, `open index.html` with a trailing `/` on the file URL, would make the test depend on how relative paths resolve, which is exactly what `f1daac2c8` decided against. Do not change `resolveOpen` or its unit test (`unit/run.test.ts:1097`).

**How to verify:** run `pnpm exec vitest run --project integration packages/verify/integration/static-page.test.ts` (the header's own command, `:6`). Check that both tests actually ran: the suite has `describe.skipIf(!chromiumInstalled)` (`:51`), so on a machine without Chromium it reports *skipped*, and that green proves nothing. If Chromium is missing, run `lingtai verify install` first.

### 2. `apps/release/integration/build.test.ts`: the board build now warns

`buildBoard` throws when `turbopackWarnings` finds Turbopack's headline (`apps/release/src/build.ts:128-133`, `board-output.ts:8,16-21`). That gate was added on purpose in `a2b438911`, *the release refuses Turbopack warnings*. **Don't loosen or filter it.** The fix belongs in whatever board-reached module set it off.

I could not read the job log from here, so I don't know which module that is. The lines printed after `Turbopack warned:` in job 157370377926 name it: the file Turbopack traced and the import chain to it.

Get those lines by running the build the way `buildBoard` does, not by running the 803 s suite. From `apps/board`, with `NODE_ENV` and every `VITEST*` unset and `LINGTAI_DATABASE_URL=postgres://build.invalid:5432/lingtai` set (`build.ts:104-122`), run `pnpm exec next build`. It takes minutes, fits in a pass, and is the check for this half. A clean run means the headline is gone from its output. Delete `apps/board/.next` afterwards so it isn't committed.

The usual cause is a server module that builds a filesystem path from runtime values (`join(process.cwd(), …)`, a `readFileSync` or `require.resolve` on a computed path), which makes Turbopack trace the whole project. Fix it in that module, for example with a static path or by moving the code behind `serverExternalPackages` the way `playwright-core` already is (`next.config.ts`). The fix must not add an `async` function or an `Effect.run*`, or the ratchet goes red.

**How to verify:** `pnpm test` and `pnpm typecheck` cover the rest. If the fix changes a module that has a unit test, that test is the unit-level stand-in. Nothing below `next build` sees this warning.

## Edges

- **Port collisions:** port `0` with one server per suite means two runs at once cannot collide. The server is closed in `afterAll` even when a test fails, the same way `dir` is removed today.
- **Retry:** none is added. An `open` that fails on an HTTP base is a real failure.
- **Cost to later changes:** none beyond today's.

## Out of scope

- A `file:` base makes `resolveOpen`'s origin check meaningless (origin `"null"`, `run.ts:252-256`), so `open /etc/passwd` would pass it. This is a backlog finding, not part of this fix.
- Adding the integration legs to `pr.ci.required` is an operator's edit to the recipe and stays one.
