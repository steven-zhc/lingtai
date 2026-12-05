# #1596 design note: the gh port reports a timeout as a signal, and `gh auth token` and `gh auth status` are retried in gh.ts

Read this beside the ticket. Most of the change follows from the ticket. This note covers four things the ticket does not say, or says wrongly:

- the classification table already has the rows this port needs;
- how `liveGh` comes to own its timer;
- which `gh auth status` results go into the loop;
- two places where the retry policy that actually applies is not the one the ticket assumes.

## 1. The table already has the rows; only `seenOf` is new

`PORT_ROWS` (`packages/domain/src/failure/port.ts`) already holds the three rows this port needs:

- `timed-out` (`:74-79`, `matches: (s) => s.timedOut === true`, transient);
- `gh-missing` (`:202-209`, `s.port === 'gh' && s.errno === 'ENOENT'`, repair `install gh (https://cli.github.com)`);
- `gh-signed-out` (`:218-225`, `s.exitCode === 4`, repair `gh auth login`).

Every other exit code matches no row. `portKind` then answers `unknown` (`:274`). Do not add rows and do not edit `port.ts`.

`seenOf` in `gh.ts` is a mapping into `PortSeen` and nothing more:

- `timedOut` becomes `{ port: 'gh', timedOut: true }`;
- `missing` becomes `{ port: 'gh', errno: 'ENOENT' }`;
- an exit code becomes `{ port: 'gh', exitCode }`.

It never sets `text`, so stderr cannot pick a kind. The repair sentence for a missing `gh` is the table's, not the one at `gh.ts:95`.

## 2. `liveGh` owns its timer

Today the timer belongs to `execFile`, through `timeout: TIMEOUT_MS` in `ghExecOptions` (`gh.ts:49`). From outside, the only clue that it fired is `failure.killed` (`gh.ts:72`), and the ticket rules that clue out.

- **What `liveGh` does instead:** drop `timeout` from `ghExecOptions`. In the `pipe` branch only, `liveGh` runs its own `setTimeout(TIMEOUT_MS)`. When it fires it sets a local `timerFired` flag and aborts a private `AbortController`. `execFile` receives `AbortSignal.any([own.signal, caller?.signal])`. Clear the timer in the callback.
- **The exported pure function:** something like `ghOutcome(error, stdout, stderr, { timerFired, callerAborted }) → GhRunResult`. Its rules:
  - `ENOENT` → `missing`.
  - `timerFired && !callerAborted` → `{ timedOut: true }`. The caller's interrupt wins a race between the two.
  - Anything else → the exit-code path (`gh.ts:73`), unchanged.
- **The two "not a timeout" cases:**
  - An abort (`code: 'ABORT_ERR'`) falls to the exit-code path and becomes `1`. Nothing reads that value: on interruption, `Effect.tryPromise` / `Effect.promise` abort the signal and discard the promise's result. The test only asserts the result is not `timedOut`.
  - A `maxBuffer` overrun (`code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'`, `killed: true`) takes the same path. It becomes `unknown` and gets one more try.
- **Testing the 15 s:** `ghExecOptions` no longer carries the 15 s. Export the constant (for example `GH_TIMEOUT_MS`) so a test can assert it is `15_000`.
- **The `inherit` branch** (`gh.ts:58-66`) is unchanged: no timer, and it never yields `timedOut`.

**Type fallout from the new variant:**

- `apps/cli/src/github-auth.ts:111-119` reads `result.code` after a `'missing' in result` check, and stops typechecking once the union grows. That result comes from the `inherit` path, which cannot time out. Narrow it with `'code' in result` and leave the wording alone.
- `apps/cli/src/doctor.ts:1144-1150` is a `Record` over the status reasons. `tsc` forces a `'timed-out'` title there, for example *gh did not answer in 15s*.

## 3. What reaches the loop never holds stdout

`retryPort` keeps the last error and hands it to `spent` as `cause`, and `GitHubFailed` takes a `cause` (`app.ts:104`, `:113`). If the loop's error held a raw `GhRunResult`, a spent token failure would carry the token two levels down. To prevent that:

- Before failing, the loop's effect maps the result to a private shape: `{ timedOut } | { missing } | { code, stderr: withoutTokens(stderr) }`.
- Wrap it in a private error class that never leaves `gh.ts`, the same idea as `FromCredential` (`app.ts:197`).
- Call `retryPort` with the `spent` overload (`retry.ts:77-81`), then map the result to `GitHubFailed(0, TOKEN_PATH, detail, undefined, { failure })` **without** `cause`.
- `detail` keeps today's sentences (`gh.ts:95`, `:102`), adds *after N retries* when N > 0, and uses *gh auth token did not answer in 15s* for a timeout. Each sentence starts with the path, so `message` does not prefix it again (`app.ts:125`).
- An exit 0 with an empty stdout is decided after the loop and never enters it. It becomes a `GitHubFailed` with `failure: { kind: 'lasting', row: null, repair: 'gh auth login', retries: 0 }`.

**The `onRetry` line:** `retryPort`'s line has no path (`retry.ts:111`). Wrap the loop the way `retryRead` does (`app.ts:277-283`): `Effect.provideService(OnRetry, (line) => outer({ ...line, path: 'gh auth token' }))`. Use `'gh auth status'` for the status loop. Leave `status` and `errno` out. Under `githubRetryLog` (`app.ts:299-305`) the line then reads `github: retrying gh auth token (no answer, timed-out), try 1 of 3 after 2s`. That needs no new formatter.

The token test feeds `stdout: 'gho_…'` with a non-zero exit, a timeout and an empty-success case. It checks `message`, every field, `JSON.stringify` of the error, and the captured `RetryLine`s.

## 4. Which `gh auth status` results go into the loop

These are decided before the loop and never enter it:

- `missing`;
- stdout that parses as JSON, whatever the exit code (`gh.ts:131`: *"A signed-out host may exit non-zero and still print JSON"*);
- non-JSON whose stderr says `unknown flag` → `too-old`. This is the one place stderr is read, and it happens outside `seenOf`, so the ticket's "stderr is never matched for a kind" still holds.

Everything else fails into the loop with the private shape from §3: a timeout, exit 4 without JSON, or any other code. When the loop spends or ends:

- `timedOut` → `{ ok: false, reason: 'timed-out', detail: 'gh auth status did not answer in 15s' }`;
- exit 4 → `signed-out`, because that is the row's meaning;
- anything else → today's `unparsed` sentence (`gh.ts:144-148`).

`Effect.promise` stays the call inside, so the status effect still cannot fail. A spent loop is caught back into a `GhStatus`.

## 5. Two places where the policy is not the one the ticket assumes

**The board's status callers run under the daemon's policy today.** Nothing provides `RetryPolicy` in `apps/board` or `packages/conductor`. The only uses of `BOARD_RETRY_POLICY` are the GitHub client's `retry` option in `apps/board/src/lib/prs.ts:433` and `:693`. `RetryPolicy` defaults to 2 s / 10 s / 30 s (`retry.ts:28-30`).

So as the code stands, `ghStatusEffect` on the setup pages would get four 15 s tries plus 42 s of waiting, about 102 s of render time, not the ~48 s the operator accepted. To match the ticket's Edge, add `Effect.provideService(RetryPolicy, BOARD_RETRY_POLICY)` at the board's three call sites:

- `apps/board/src/app/setup/repository/page.tsx:37` (`repositoryList`);
- `apps/board/src/app/setup/repository/read/page.tsx:35` (`ghLoginHere`);
- `apps/board/src/app/setup/repository/read/actions.ts:41` (`ghLoginHere`).

Do **not** add it in `repository-list.ts` itself: `apps/cli/src/first-project.ts:1211` calls the same function and should keep the daemon's policy. This uses only what #1595 provides, and `gh.ts` stays policy-free. Under the 3 s budget, `createGhReader`'s token loop is still bounded by its own 15 s (`gh-reader.ts:19`, `:84`), as D2 says.

**A write's token loop is outside the client's retry settings.** `send` runs a write as `Effect.flatMap(token, request)`, outside `retrying(...)` (`client.ts:865`, and `bounded` at `:873`). For a write, the gh token loop therefore takes the context's policy and the default no-op `OnRetry` (`retry.ts:50-52`). On the board that means daemon-length waits. In the daemon it means retries that are never logged.

Fix it at `client.ts:841`: `token = withRetry(options.retry)(Effect.suspend(() => ghTokenEffect(run)))`. A read is unaffected, because its `retrying` already covers the token. The 60 s `READ_TIMEOUT` around token plus request stays and bounds both (D2).

## 6. Docblock and checks

- The `ghTokenEffect` / `ghStatusEffect` docblock states the worst cases:
  - daemon: 4 × 15 s plus 42 s ≈ 102 s;
  - board: 3 × 15 s plus 3 s ≈ 48 s.
- Every claim can be checked at unit level:
  - the 15 s and the timer rules, through `ghOutcome`;
  - the loops, with a fake `GhRun` under `TestClock`, as `packages/github/unit/retry-reads.test.ts:6` and `:55` already do;
  - the `inherit` path called once, with a counting fake;
  - the board policy at the page sites, by a unit test that the policy is provided, or by reading the diff.
- Nothing here needs `pnpm test:integration`. `liveGh` actually spawning `gh` is the only part no unit test reaches, and `ghOutcome` stands in for it.
- No new `async` function. `liveGh` stays a function that returns a Promise, so the ratchet does not move.
