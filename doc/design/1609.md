# #1609 design note: `failureOf` on the `github-actions` provider

This note covers only what the ticket leaves open or gets wrong against this worktree. Everything else, follow the ticket as written.

## 0. The ADR the ticket cites is not in this worktree

The ticket says *"0131 §6 already says this"* and cites `72029d113`. That commit exists in the object store, but `git merge-base --is-ancestor 72029d113 HEAD` is false and no branch contains it.

The 0131 in this worktree is still the older text:
- `doc/decisions/0131-a-pr-goes-from-draft-to-merged.md:208-209`: *"answers `detect` … and `observe(sha)` … with `failureExcerpt` optional"*
- `:199-202`: *"A red run is the person's in 0.16 … Lingtai never re-runs a workflow (that would need `actions: write`)"*

There is no §6.5 and no mention of annotations, the 60 lines or the 4 000 characters.

**Decision: do not edit 0131 in this change.** The rewrite is `72029d113`'s, and it also decides re-running (#1632). If this ticket put in its own version of the same paragraph, the two would conflict when that commit lands. 0131's status line reads *"proposed · 2026-11-22 · not yet built"* (`:3`), so this does not contradict an accepted ADR and no superseding file is needed.

Two consequences for the code:
- The comment that replaces `ci-github-actions.ts:99` should state the fact (*"the job, its log and re-running need the App's `actions` permission; read is #1609, write is #1632"*) and cite issue numbers, not *"0131 §6.5"*. That section does not exist on this branch, and a reviewer who goes looking will not find it.
- `failureOfLog`'s doc comment should give the three sources and the 4 000-character cap itself, citing #1609, so it does not depend on ADR text that is not here yet.

## 1. `githubText`: the storage leg never fails as a GitHub status

`asChecksCall` (`client.ts:833-838`) turns any 403 that is not a rate limit into a `PermissionDenied`. If the second hop's status reached the client as `err.status`, an expired pre-signed URL (storage answers 403) would come out as *"the App's `actions` permission at `read` is missing"*. That is the wrong page to send a person to.

**Decision:**
- Only the first hop (`api.github.com`) passes its status through as `GitHubFailed(status, path, message, limits)`, built the way `app.ts:221-228` builds it. That covers 403, 404 and 410 from the API.
- A non-2xx from the `Location` host is `GitHubFailed(0, path, 'the log storage answered <status>')`:
  - `path` is the API path (`/repos/…/actions/jobs/{id}/logs`), never the storage URL.
  - The storage body is not quoted. An S3 or Azure error body can echo the signature, and the ticket says the URL is never logged or recorded.
- A 302 with no `Location` is `GitHubFailed(0, path, …)`.
- A 2xx on the first hop with no redirect is read as the body.
- Only the first hop goes through `observedRequest` and `report(remainingOf(response))` (`app.ts:181-204`). Storage carries no rate-limit headers.

**Same as `githubJson`:** one `Effect.tryPromise` owns the signal from the first request to the last byte of the second body (`app.ts:177-178`: *"One `tryPromise` owns the signal from the request to the last byte of the body, so an interruption after the headers still aborts the transfer"*). A timeout then aborts a download that has stalled.

**The 32 MiB cap is enforced while reading, not after:**
- Fail at once when `content-length` is over the cap.
- Otherwise read `response.body` with a reader and a streaming `TextDecoder`, and cancel the reader and fail when the running byte count passes 32 MiB.
- `response.text()` cannot be capped, so it is not used.

**No `async` keyword anywhere in this, arrows included.** `packages/github` is held at `{ "async": 0, "run": 0 }` (`packages/domain/unit/effect-ratchet.baseline.json:5`). Write the read loop as a `.then` recursion, the way `githubJson` uses `.then`, inside the one `tryPromise`.

## 2. The 60 s bound covers one attempt, not the wait for a rate limit

`client.ts` has no timeout today. `send` (`client.ts:796-804`) wraps the request in `locking`, which is a retry: on a rate limit it asks the port and sleeps (`client.ts:754-771`, `Effect.sleep(Duration.max(answer.after, MIN_RATE_LIMIT_WAIT))`). An `Effect.timeout` around `send` would therefore count that sleep, and a rate limit would come back as *timed out*.

**Decision:**
- Put the timeout inside `locking`, around the `githubJson` or `githubText` call within `Effect.flatMap(token, …)`. Add a sibling `sendText`, or a timeout parameter on `send`.
- On timeout, fail with `GitHubFailed(0, path, 'timed out')`, the shape `pr.ts:1236-1246` already uses for its own `within` wrappers.
- Leave the existing reads' behaviour alone.

The conductor's `within` wrapper (`pr.ts:1229-1248`) spreads `...github` and `...provider`, so the new methods pass through it without a bound of their own. That is fine, because the client now bounds them. No change to `pr.ts`.

## 3. The failed step's section: where vitest's own `##[error]` lines sit

`check.yml` names no reporter, so vitest adds its `github-actions` reporter. That is the run where the annotation in run 43444894522 came from. That reporter prints `::error file=…` lines, and the log shows them as `##[error]…` *inside the `test` step*, before `##[error]Process completed with exit code 1.`

With the ticket's rule (*through the first `##[error]`*), the section ends at vitest's first annotation line. Whether the `Test Files` / `Tests` summary lines are still inside the section depends on where vitest prints those lines relative to its summary.

**Decision:**
- Keep the start rule as written.
- End the section at the first `##[error]Process completed with exit code` line after that start. When there is none, end it at the first `##[error]`.
- The two rules agree on job 142687960020 (`integration.yml` names its reporters, so that log has no vitest `##[error]`). Every Done-when test on that fixture holds either way.
- **Settled by:** the raw log of job 131951668169 (run 43444894522, `check`), specifically the line order of `Test Files`, `Tests`, the first vitest `##[error]` and the `##[error]Process completed…` line. Cut a second vitest fixture from that log and assert both summary lines are kept.

## 4. tsc output in this repository is prefixed by pnpm

`pnpm typecheck` is `pnpm -r --if-present typecheck` (`package.json:15`), run by `check.yml:54`. Under `-r`, pnpm prefixes each package's output with the package and script name, and paths are relative to the package. The ticket's `/^\S+\(\d+,\d+\): error TS\d+:/` is anchored at column 0 and would not match those lines.

This is not a failure: the ticket's safe rule sends such a log to its last 60 lines, which is the intended answer for an unrecognised format. But it means this repository's own red `typecheck` never gets the tsc reading.

**Decision:**
- Drop only the `^` anchor: `/\S+\(\d+,\d+\): error TS\d+:/` tested anywhere in the line, with the whole line kept. Every line the anchored form matches, this one matches too.
- The tsc test carries one bare `tsc` line and one in pnpm's recursive form.
- **Settled by:** the `typecheck` step's log of any red `check` run on this repository. Cut the prefixed fixture line from it rather than guessing the prefix's exact shape.

## 5. Smaller decisions

- **BOM.** Strip a leading `\uFEFF` from the log before splitting. The first line's timestamp is otherwise left in. Check the first bytes of the 142687960020 fixture.
- **`failureOf` stays optional on `CiProviderShape`** (`failureOf?(check): Effect<CiFailure | null, Error>`), as `failureExcerpt?` was (`ci.ts:36`). The fake provider in `pr-ci.test.ts:85` and a future Jenkins adapter have none. `canReadLogs: true` means it is defined; nothing enforces that, and nothing calls it yet.
- **`job(id)` takes a number.** `failureOf` passes `Number(check.id)`. `id` is only ever set from a numeric `run.id`, so no further check is needed.
- **Annotations: one page.** Request `?per_page=50` (the endpoint's maximum) and do not paginate. The result is an excerpt under a 4 000-character cap, not a listing anyone reads as complete.
- **`checkRunsAt` becomes stricter, which breaks a fixture.** A check run without a numeric `id` now fails. The fixture in `packages/github/unit/checks.test.ts` (*"reads the check runs by the fields named"*, from line 37) has no `id` and must gain one. `ci-github-actions.test.ts:48-56` builds its `GitHub` with `as unknown as GitHub`, so typecheck will not flag its runs. Add `id` and `app` there by hand for the new `observe` test.
- **The `.github` warning filter** compares `path === '.github'` exactly, not by prefix. A warning on `.github/workflows/x.yml` is the project's own and is kept.
- **`CiFailure` is a plain interface in `pr-checks.ts`, beside `CiCheck` (`:26-33`), with no schema.** Nothing persists it: `checkRows` (`pr.ts:543-550`) copies named fields, and #1634 decides what an event carries.

## Verification

Everything in Done-when is unit-level: a stubbed `fetch` as in `checks.test.ts:26-32`, and pure functions over fixture strings. `pnpm test:integration` is not needed and not asked for.

A `fetch` stub can return `new Response(null, { status: 302, headers: { location } })`. Node's `redirect: 'manual'` exposes that status and header, so the no-`authorization` assertion is made on the second call's `init.headers`.

For the stalled answer, return a `Response` whose `ReadableStream` never closes, and run under `TestClock` or a short override. A real 60 s wait has no place in the unit half.
