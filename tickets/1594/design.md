# Design: #1594, retrying GitHub reads by kind

The ticket already gives the shape. This note covers only what the code says that the ticket doesn't.

## The loop exists; use the overload that keeps `GitHubFailed`

#1595 is merged (`cca2df748`). The loop is `retryPort` in `packages/env/src/retry.ts:69-115`. `@lingtai/github` already depends on `@lingtai/env` and `@lingtai/domain` (`packages/github/package.json`), so no new dependency is needed.

Call the three-argument overload, `retryPort(effect, seenOf, spent)` (`retry.ts:73-77`). The two-argument form adds `PortSpent` to the error type. The docblock at `retry.ts:63-67` says: *"a lasting failure no longer reaches a handler for the port's own tagged error; a port that must keep its own type passes `spent` and gets `E` back."* `E` has to stay `GitHubFailed` because callers branch on `.status`: `client.ts:854`, the `as…Call` mappers and `pr.ts:397`.

`spent` builds a new `GitHubFailed` with the last try's status, path, detail and limits, plus the four fields `kind`, `row`, `repair`, `retries`, with the last error as `cause`. Put the four fields directly on `GitHubFailed`, not under a `failure` key. `portFailureOf` (`packages/domain/src/failure/port.ts:285-298`) reads either form, but `isFailure` (`port.ts:270-279`) needs all four set to valid values. So a `GitHubFailed` that was never through the loop must leave `kind` null so it does not look spent. Add `errno: string | null` and the lasting mark the same way, through the constructor's optional last argument (`app.ts:88`), so the existing `new GitHubFailed(status, path, detail, limits)` calls still compile.

## Telling a credential failure from a request failure

This is the one decision the ticket leaves open. D2 says a credential failure passes through the loop unclassified. The `retry.ts:14` docblock says the same: *"a request's loop re-reads the token each try and passes a token failure through (`seenOf` → `null`)."* The problem is that every credential fails with the same type as the request:

- the installation token is `Effect.Effect<string, GitHubFailed>` (`app.ts:463`);
- the App JWT is `appJwtEffect`, which returns `GitHubFailed` (`app.ts:162-163`);
- the `gh` token is wrapped the same way (`client.ts:831`).

So a `seenOf` that only sees the error cannot tell a mint's 503 from a request's 503. A mint that has used up its own loop would then be retried again by the request's loop, which is the nesting D2 forbids: up to 4 × 4 tries and 42 s + 42 s of waits.

**Decision:** inside the loop body, wrap the credential's failure in a private class local to `client.ts`/`app.ts`, for example `class FromCredential { constructor(readonly error: GitHubFailed) {} }`. `seenOf` returns `null` for it. Right after `retryPort`, unwrap it back to the original `GitHubFailed` with `Effect.catchIf(..., e => e instanceof FromCredential, e => Effect.fail(e.error))`. Callers and the public types never see the wrapper.

The body of each loop is then:

```
Effect.flatMap(Effect.mapError(credential, (e) => new FromCredential(e)), (c) => request(c))
```

Do not separate the two with a field on `GitHubFailed`, such as "this came from the token". The same object would then mean different things depending on which loop reads it. The mint's own loop in `installationToken` must classify that same `GitHubFailed`, not skip it.

The other wiring follows from this:

- **The forget-on-401/404 `tapError` on `token`** (`client.ts:838-842`) stays where it is: on `token`, outside the loop.
- **`send`'s 401 → `forget` `tapError`** (`client.ts:854`) moves into the loop body, around the request only, so it runs once on the try that met the 401. A 401 is lasting, so the loop ends on that same try.

## One `seenOf` in the package

Put a single `seenOfGitHub(e: unknown): PortSeen | null` next to `isRateLimited` (`client.ts:782-789`). In order:

1. A `FromCredential` → `null`.
2. `isRateLimited(e)` → `null`, which is D1. Nothing else stops a rate limit on the board: there `lockingWith` passes it through (`client.ts:812`, `port !== undefined`).
3. Otherwise `{ port: 'github', status, errno, retryAfter }`, with `retryAfter` set only for a 5xx, plus the lasting mark when present.

The fields come from `PortSeen` at `port.ts:20`; read the rest of that interface and the `port: 'github'` rows from `port.ts:134` on to see which names `portKind` reads. The mint's loop and the installation lookup's loop use the same function.

## Where the wrapper sits in each site

- **`send`, `GET` only**: `locking(retryPort(body, seenOfGitHub, spentGitHub))`.
- **`bounded`'s reads**: `locking(tapError(timeoutOrElse(retryPort(…), 60 s)))`. The 60 s from `client.ts:863-869` keeps the same place, outside the loop. Give `bounded` a `method` argument, or a separate `boundedRead`, so `rerunFailedJobs` (`:1272`) never enters the loop.
- **The mint**: inside the permit, replace `fetchToken` with `retryPort(fetchToken, …)` at `app.ts:488`. `fetchToken` signs the JWT on each try already (`app.ts:476-480`).
  - The `retry.ts:20` docblock says *"The loop holds no lock and no permit … a wait never holds a permit (0122 §6)"*. That is about mirror permits. `refreshing` here is a different lock, and the ticket explains why its wait must hold it.
  - Put a one-line comment at the call naming `app.ts:453-459`, so a reviewer reading `retry.ts:20` doesn't "fix" it.
- **The installation lookup**: wrap the JWT and `GET` inside `installationForRepoEffect` (`app.ts:357-364`), with the same credential wrapper around the JWT.

## Tests

Every check is a unit check. Stub `fetch` and drive time with `TestClock`; no integration test is needed. The claim "two concurrent callers, one mint sequence" is checked by counting stub calls on `/access_tokens`: two callers forked together against 503, 503, 201 should give exactly 3 calls.

For "a token source that fails is called once", the failing source must answer a 503. A 503 is transient: without the `FromCredential` wrapper the request loop would retry it, and the source would be called 4 times. A source failing with a 401 or 404 would pass either way and prove nothing.

`packages/github`'s ratchet baseline stays `{ "async": 0, "run": 0 }`: `retryPort` is an Effect, and nothing here calls `Effect.run*`.
