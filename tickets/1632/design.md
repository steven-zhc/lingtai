# #1632: shape

## Where it goes

- **`packages/github/src/client.ts`**: add `rerunFailedJobs(runId: number): E<void>` to the `GitHub` interface. Put it next to `job` at `:396` and its implementation next to `job` at `:1225`. Leave the promise face alone: `GitHubClient` (`:588`) has no `job` either, and its comment says it is "kept for the callers #790 has not moved".
- **`packages/github/src/app.ts`**: add the `actions` row to `REQUIRED_PERMISSIONS`. The ticket's line numbers are out of date since #1609 merged. The array is now at `app.ts:388-396` and `permissionGaps` at `:406-418`.
- **`doc/decisions/0114-a-github-app-not-a-token.md`**: add the row to the table at `:87-95`. Also change the sentence above the table, `:85` *"The permissions are these seven, and only these."*, to say eight. 0114 is in `doc/decisions/`, where *"a decision that changes is an edit to its topic's ADR"* (CLAUDE.md), so edit it in place.
- **`packages/conductor/src/ci.ts`** and **`ci-github-actions.ts`**: add `rerun?` and the adapter.

These need no edits and change by themselves:
- `defaultPermissions()` (`manifest.ts:62-64`) builds the manifest from `REQUIRED_PERMISSIONS`.
- `onboard.ts:318-322` prints the list.
- `doctor.ts:1207` prints ``requires ${REQUIRED_PERMISSIONS.map(…)}``.

**Do not touch 0131.** The §6 rewrite the ticket cites (`72029d113`) is on local `main` but is not in this worktree: `git merge-base --is-ancestor 72029d113 HEAD` says no. Here, `0131-a-pr-goes-from-draft-to-merged.md:201-203` still reads *"Lingtai never re-runs a workflow (that would need `actions: write`)"*. That text is old and gets replaced when `main` merges in. Editing it here only buys a merge conflict.

## Decisions the ticket doesn't make

**1. `runId` 0 means the job names no run.** `job()` never returns an absent run. It turns one into zero: `client.ts:1236` reads `runId: typeof raw['run_id'] === 'number' ? raw['run_id'] : 0`. So `rerun` must treat `runId === 0` as *the job names no run* and fail with that reason. Otherwise it would post `/actions/runs/0/rerun-failed-jobs` and report GitHub's 404 instead.
- Keep `JobRun.runId: number` as it is. `failureOf` doesn't read it, and the provider is the one reader that cares.
- Test it with a fake `job` that answers `runId: 0`.

**2. A 201 with an empty body has to succeed.** `githubJson` parses every 2xx except 204: `app.ts:212` reads `response.status === 204 ? … : response.json()…`. A body that doesn't parse is `GitHubFailed` with status 0 (`app.ts:165-168`, *"a 2xx whose body does not parse, is a `GitHubFailed` with status 0"*). The ticket says *"a 201 with any body is success"*.
- Fix it at the source: in `githubJson`, read an empty 2xx body as `undefined`, the same as 204.
- Do it by reading `response.text()` and running `JSON.parse` only on a non-empty string. A throw inside the `.then` still lands in the same `catch: failed(path)`, so a non-empty body that doesn't parse still fails as it does today. Update the doc comment at `:165-168` to say an empty body is not a parse failure.
- Do not catch the status-0 parse error inside `rerunFailedJobs`. That would also swallow a real network failure, which is status 0 too.
- Unit tests: a 201 with body `{}` and a 201 with an empty body (`new Response(null, { status: 201 })`) both succeed.

**3. An in-progress run's 403 is not a permission.** The ticket wants two things that conflict for one response. Done-when says every non-rate-limit 403 becomes `PermissionDenied`. Edges says GitHub's 403 *"This workflow run is not completed"* fails with GitHub's message.

The rule is that a refusal must not send a person to the wrong page. The client already follows it for rate limits (`client.ts:869-872`): *"A secondary rate limit is also a 403 and is passed on unchanged: calling it a permission would send a person to the wrong page."* A `PermissionDenied` under `gh` tells the person to run `gh auth refresh` (`client.ts:70-72`). For a run that simply hasn't finished, that is the wrong advice, and #1633 would turn it into a wait naming the permission.

So:
- A 403 whose `message` matches `/not completed/i` stays a plain `GitHubFailed(403, …)` with GitHub's message.
- Every other non-rate-limit 403 is `PermissionDenied(err, 'actions', 'write', 'app' | 'gh')`.
- `asReadCall` (`:897-903`) hardcodes `'read'`. Add a level parameter, or a sibling `asActionsWrite`, rather than copying the `catchIf` a fifth time.
- The exact wording of GitHub's message can't be checked from here. What would settle it is the error text #1633 records on its first refused re-run. Pin the stub in the unit test to `{"message":"This workflow run is not completed"}` and say in a comment that the wording is GitHub's, not ours.

**4. Read every job first, then post.** The ticket says *"`job(id)` failing for one check fails `rerun` with that reason; no run is re-run half-way silently."* The only order that guarantees this is two phases:
1. `Effect.forEach` over the checks that have an `id`, calling `job(Number(id))`. This is the same conversion as `failureOf` at `ci-github-actions.ts:122`. Collect the `runId`s into a `Set`.
2. Post once per run, one after another.

A failure in step 1 re-runs nothing. A failure in step 2 after some runs were accepted can't be undone. In that case the error message names the runs already accepted (*"re-ran run 11; run 12: …"*), so a partial success is never a silent one. The return type stays `Effect<void, Error>`.

Don't filter the checks by `state`. The caller hands over the ones it judged red, and `rerun-failed-jobs` only re-runs failed jobs anyway.

**5. Use `bounded`, not `send`.** The ticket asks for a 60 s timeout, and `bounded` (`client.ts:848-862`) is the only path that has one (`READ_TIMEOUT`, `:787`). Its comment says *read*; make it say *one attempt*.
- Unlike a read, a POST that times out may already have been accepted by GitHub. So `rerun` failing on a timeout means *unknown*, not *not started*. Put that in `rerun?`'s doc comment for #1633 to read.
- A retry after a rate limit (`lockingWith`, `:795-810`) is safe, because a rate-limited request was never accepted.

## Comments this makes stale

Rewrite these in the same commit. Each one says the permission isn't asked for yet:
- `client.ts:393-394`: *"Needs the App's `actions` permission at `read`, which 0.16 does not ask for (#1632 adds it)"*.
- `client.ts:402`: the `jobLog` comment's mention of `actions`.
- `ci-github-actions.ts:107-109`: *"need the App's `actions` permission, which 0.16 does not ask for … #1632, which adds `actions: write` with its code. Until then the check's `details_url` is its log link only."* Only the comment changes in this ticket. Listing artifacts is not in scope.
- `ci.ts:16`: `canRerun` gets the same kind of doc comment `failureOf` has at `ci.ts:35-38`: *defined when `capabilities.canRerun` is true*.

## Tests (all unit)

- **`packages/github/unit/job-reads.test.ts`**: it already stubs `fetch` with an App installation (`:21-45`). Add `rerunFailedJobs` cases next to the existing reads:
  - the method is `POST` and the path ends `/actions/runs/{id}/rerun-failed-jobs`;
  - a 201 with body `{}` and an empty 201 both succeed;
  - a non-rate-limit 403 is `PermissionDenied` with `permission === 'actions'` and `level === 'write'`;
  - the *not completed* 403 is a plain `GitHubFailed`;
  - a 422 and a 5xx fail with their status.
- **`packages/conductor/unit/ci-github-actions.test.ts`**: its `provider(over)` fake (`:104-127`) casts a partial object to `GitHub`, so adding `rerunFailedJobs` to the interface breaks no fake. Extend the override keys with `rerunFailedJobs` and record its calls. Cases:
  - two checks in one run make one call;
  - checks in two runs make two calls;
  - only id-less checks fail with *nothing here can be re-run*, and no `job` read happens;
  - one `job` read failing makes zero posts;
  - `runId: 0` fails with *the job names no run*;
  - a second post failing names the first run as re-run.
- **`permissionGaps`**: add a unit test for an installation that grants the seven old permissions but not `actions`. It returns exactly one gap, `{ name: 'actions', need: 'write', have: 'none' }`.
- **The ratchet**: write the new client method and the adapter as `Effect.fn`/`Effect.gen`, like `job` (`client.ts:1225`). Neither adds an `async` function or an `Effect.run*` call, so the baseline doesn't move.

Every claim above can be checked by the unit tests. None of it relies on `pnpm test:integration`.
