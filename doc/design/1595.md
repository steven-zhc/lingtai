# #1595: the design note

The ticket settles most of this. What follows is the arithmetic the answer fixed, plus the decisions the ticket leaves to whoever builds it. Where the ticket and this note disagree, the ticket body and the answer between its markers win.

## How long `retryPort` waits (settled by the answer)

The bound is the sum of the policy's waits. Daemon: 2 + 10 + 30 = 42 s. Board: 1 + 2 = 3 s. Before retry *i*:

```
wait_i = min( max(policy[i], retryAfter ?? 0),   // retryAfter only when the failure is a 5xx
              policy[last],
              total(policy) − waited_so_far )
```

- **Daemon, a 503 with `retry-after: 5`:** waits 5, 10 and 27 s (42 s). **Board:** waits 2 and 1 s (3 s). These are the Done-when numbers. Write the test as *5, 10, 27*, not *5, 10, 30*.
- **When the budget runs out, the waits shrink but the tries don't.** If an early `retry-after` uses the whole budget, a later wait can be 0 s, and that try still runs. The number of tries comes from the policy's length, and only waiting is bounded. Example: daemon with `retry-after: 30` waits 30, 12 and 0 s, so `retries: 3`.
- **Hold the policy as `readonly Duration[]`**, not as separate waits and total, so the two can't disagree. Compute the total once with `Duration.sum`, and measure with `TestClock` in tests.
- **0108 §24 is not changed for the bound.** `doc/decisions/0108-a-refusal-buys-a-round.md:614-616` already says *"waiting 2, 10 and 30 s (or the `retry-after`), so at most 42 s"*. The D1 edit at `:602` (drop *"a 429 with `retry-after`"*) and the D2 paragraph still go in. Edit 0108 in place, not in a new superseding file. CLAUDE.md: *"A decision that changes is an edit to its topic's ADR, not a new file beside it"*, and that applies to `doc/decisions/` from 0100 on.

## Decisions the ticket leaves open

**1. `@lingtai/env` gains a dependency on `@lingtai/domain`.**
- Today env depends only on `effect` and `yaml` (`packages/env/package.json:14-17`).
- `retryPort` has to call `portKind`, so add `"@lingtai/domain": "workspace:*"`, as `packages/repo/package.json:15` and `packages/github/package.json:11` already do.
- No cycle: `packages/domain/package.json` names no `@lingtai/*` package, and nothing in `packages/domain/src` imports `@lingtai/env`.
- `pnpm install` rewrites `pnpm-lock.yaml`. That change is expected; commit it.

**2. What a port row has in common with `FailureRow`, and what it doesn't.**
- `FailureRow` is a union keyed on `platform` (`classify.ts:86`), and `classify` walks `FAILURE_ROWS` narrowing on it (`classify.ts:262-277`).
- Adding a `'port'` member to that union would make `classify`'s last branch (`return { platform: 'runtime', … }`) handle a case it never sees.
- So `PortRow` reuses `RowBase` (`classify.ts:47-50`, the `says` field; export it) but stays its own interface:

  ```
  { name: string; port?: PortSeen['port']; kind: 'transient' | 'lasting';
    repair?: string; says: string; matches: (s: PortSeen) => boolean }
  ```
- `name` is what `portKind` returns as `row`. A unit test holds names unique across `PORT_ROWS`.
- The two git rows keep the names of the `classify` rows they delegate to: `unreachable` and `remote-error`.

**3. Rendering the doc.**
- `renderRecognised` (`doc.ts:57-64`) only knows `FAILURE_ROWS`.
- Add a second marker pair with its own render and splice functions for a new *Lingtai's own ports* heading. Each bullet shows kind, signal (`says`) and repair.
- `platform-errors.ts` applies both splices. The freshness test (`failure-classify.test.ts:132-138`) checks both, and its message still names `pnpm docs:errors`.
- Don't put the port rows inside the existing markers. Its first comment says the section is generated *"from packages/domain/src/failure/classify.ts"* (`platform-errors.md:102`), and that would stop being true.

**4. `PortSeen` gets one field beyond the ticket's list: `ratelimitRemaining?: number | null`.**
- The Done-when needs `portKind` to throw on *"a 403 with `x-ratelimit-remaining: 0`"*. `classify`'s 403 rows read that from `ratelimitRemaining` (`classify.ts:66-70`, `:135-161`), and none of the ticket's fields carries it.
- The guard: if `status === 429`, throw. If `status === 403`, call `classify({ platform: 'github', status, text: text ?? '', ratelimitRemaining, retryAfter })` and throw if it answers `rate-limited`.
- Only the guard reads that field. Throw a plain `Error` naming D1. It is a defect, never a typed failure.

**5. A kill without `timedOut` is lasting, not unknown.**
- The ticket says *"a kill alone is a caller's interrupt, never retried"*. Leaving it rowless would make it *unknown*, and unknown gets one retry.
- So it gets a lasting row, `killed`, with no `repair`. Its `says` explains that the signal was not a timeout Lingtai sent itself.
- In practice `retryPort` never reaches this. A fiber interrupt stops the loop before any `seenOf` runs.

**6. Row order and scoping.**
- `PORT_ROWS` is tried top to bottom and the first match wins, as `classify.ts:7-12` already requires.
- Token rows come before the plain 401 row, so the repair names the App rather than `gh auth login`. Scope them to `port: 'github'`, with `status` 401 and `text` matching expired/revoked.
- `ENOENT` is scoped to `gh` and `git`, with repairs *install gh* and *install git*.
- `gh` exit 4 is scoped to `gh`.
- `index.lock` is scoped to `git` and matches the `Unable to create '…/index.lock': File exists` text.
- The two git `text` rows call `classify({ platform: 'git', text })` and match when the answer's `kind` is `unreachable` or `remote-error`. That keeps `classify`'s order: `base-protected` and `push-rejected` win over both (`classify.ts:7-12`). Such text therefore answers *unknown*, never transient. That's intended, because a push is never blindly repeated (0108 `:609-613`). How git calls are wired is #1597's job.
- `SQLITE_CANTOPEN`'s repair is fixed text naming `lingtai.db` under the state directory (`~/.lingtai`, or `LINGTAI_HOME`), because that is the file opened (`packages/env/src/index.ts:799`: `join(stateDir(from), SQLITE_LOG)`). `database:` in `config.yml` only selects the store and holds no SQLite path, so the repair never points at it. `portKind` does no IO, so it can't print the actual path.
- **The 401 and 403 rows say which credential failed.** `PortSeen.auth?: 'app' | 'gh'` names it (the `gh` port implies `gh`). `unauthorised-app` / `forbidden-app` repair the GitHub App; `unauthorised-gh` / `forbidden-gh` repair `gh`; when the port cannot say, `unauthorised` / `forbidden` give a repair that names both rather than guessing one. `token-expired` stays App-only.

**7. undici codes.**
- Nothing in the repo depends on `undici` directly. `app.ts` uses the global `fetch`, which is Node 26's bundled undici.
- The installed transitive copy defines both codes: `UND_ERR_CONNECT_TIMEOUT` at `node_modules/.pnpm/undici@8.12.3/node_modules/undici/lib/core/errors.js:26` and `UND_ERR_SOCKET` at `:260`.
- Keep both, cite those lines in each row's comment, and note that the bundled undici is the one that actually runs.

**8. When the kind changes between tries.**
- Read every failure fresh. A try's limit comes from the kind of the failure just seen: transient allows the policy's length, unknown allows 1, lasting allows 0. Stop once `retries` reaches that limit.
- So a 502 followed by an empty-signal failure stops after one retry, as *unknown*.
- If `seenOf` returns `null` partway (for example a 403 rate limit after a 502), that error leaves at once and unchanged. It does not go through `spent`. The test for `seenOf → null` covers the first try, and one more case covers a later try.
- `PortFailure.kind` is always the kind of the last failure.

**9. `retryPort`'s shape.**
- Signature: with a `spent` callback, `Effect<A, E, R> → Effect<A, E, R>`; without one, the default wrapper is `PortSpent`, so the error type becomes `E | PortSpent` (an overload; no cast), and a handler for the port's own tag does not see a lasting failure unless the port passes `spent`. No new `R`, because `RetryPolicy` and `OnRetry` are `Context.Reference`s with defaults, as at `packages/repo/src/mirror-lock.ts:42`.
- `OnRetry` is `(line: { port, row, attempt, of, wait }) => Effect<void>`, defaulting to `Effect.void`. Its `of` is the try limit for the current kind.
- The loop is an `Effect.gen` with `Effect.sleep`; don't use `Effect.retry` or a `Schedule`. The wait depends on the failure just seen and on the shared budget, and a hand-written loop keeps that arithmetic in one place you can test.
- No `async` and no `Effect.run*`, so the ratchet is unchanged.
- Interrupt test: fork, `TestClock.adjust` into the first wait, `Fiber.interrupt`, then assert the effect's try counter is still 1.

## Verification

Everything here is checked at unit level: `portKind` and `portFailureOf` as plain functions, `retryPort` under `TestClock`, and the doc's freshness test. Nothing needs `pnpm test:integration`. No port is wired, so there is no run-log line or event to check yet. The retry line in the run log only appears once a daemon sets `OnRetry`, which this ticket does not do.
