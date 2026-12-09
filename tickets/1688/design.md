# #1688: one function for the push rule

## Where it goes

Both new functions go in `packages/repo/src/network.ts`, under `retryUnreachable` (`network.ts:16-34`). Export them from `packages/repo/src/index.ts`, where `:15` already exports `retryUnreachable`. `conduct.ts` already imports `retryUnreachable` and `type RepoFailed` from there (`conduct.ts:258-259`). After the change it imports the two new names, and `retryUnreachable` drops out of its import list, because no push site calls it any more.

- **`pushSettled(push, settle, waits = UNREACHABLE_WAITS)`** has type `Effect<string, RepoFailed, R>`. Here `push` is `Effect<string, RepoFailed, R>` and `settle` is `(err: RepoFailed) => Effect<string, RepoFailed, R>`. The body is the composition `gitAskedEffect` writes today at `conduct.ts:2560-2566`: run `push` under `Effect.result`, return the success, otherwise `yield* settle(failure)`, and wrap the whole try in `retryUnreachable(…, waits)`. Keep the comment at `:2559` with the code: *"`recover` runs inside each try, so what it reads is retried with the command."* That sentence is the "Watch out" row, and `land-unreachable.test.ts:96` pins it.
- **Return the Effect, not a `Result`.** `gitAskedEffect` wraps in `Effect.result` (`:2566`), but `integrate.ts:671` wraps it at the call site instead. So the conductor sites write `yield* Effect.result(pushSettled(…))`, and every caller then reads `Result.isFailure(pushed)` exactly as it does now.
- **`settle` is required.** The arm-alone push (`conduct.ts:3224-3227`) passes `Effect.fail`, which means "no look". A forced `+HEAD:` push carries no lease, so it can never answer `stale info`. A required argument makes every push state its look, and #1597 can see that from the signature.

## The look is the caller's, including which error comes back

Don't try to make the conductor looks and the lane look into one rule. They disagree on purpose about what a failed read returns:

- **In `conduct.ts`** (`:3199-3205`, `:4153-4159`), an `ls-remote` failure classified `unreachable` returns **the read's own failure**, so that try counts as unreachable and is retried. Any other read failure returns the push's error.
- **In `integrate.ts`** (`:664-666`), `landedAlready` goes through `Effect.orElseSucceed(() => false)`, so the push's error **always** comes back. The comment at `:641-642` says so: *"a read that fails is another try and the push's own failure is what comes back — never the read's."*

So `pushSettled` never inspects or rewrites what `settle` returns. It passes it straight to `retryUnreachable`. The lane's `settle` is the body of the current `catchTag` at `integrate.ts:661-669`, moved unchanged: it classifies, checks for `remote-error` / `push-rejected`, then runs `landedAlready`. Its `push` argument is the bare `at([...push args], cwd)` (`at` is defined at `:342`), and `waits` is the local at `:343`. The swap from `Effect.catchTag('RepoFailed', …)` to `Effect.result` plus `isSuccess` is equivalent, because `at` fails only with `RepoFailed` (`network.ts:17` already requires that of anything it retries).

## The `stale info` helper

Add **`staleLeaseSettled(git, expect)`** in `network.ts`, beside `pushSettled`:

- `git` is `(args: string[]) => Effect<string, RepoFailed, R>`. This is the runner the ticket's "Watch out" asks for, because `@lingtai/repo` cannot reach `gitHere` (`conduct.ts:2512`).
- `expect` is `ReadonlyArray<readonly [ref: string, sha: string]>`.
- It returns the `settle` callback.

What it does: if `!/stale info/i.test(err.stderr ?? err.detail)`, it returns `Effect.fail(err)`. Otherwise it runs `ls-remote origin <refs…>`. On a failed read it applies the `unreachable`-or-`err` rule from `:3199-3205`. On a successful read it parses the output into the ref→sha map from `:3206-3211`, and succeeds with `''` only if every expected ref is at its sha.

- Publish passes `[[refs/heads/${branch}, head], [refs/heads/${arm}, head]]`.
- `landNow` passes `[[refs/heads/${branch}, on.onSha]]`.

`landNow` uses a different parse today: `listed.success.split(/\s/)[0] === on.onSha` (`:4160`). For a one-ref `ls-remote`, the map lookup gives the same answer in both possible cases. An absent ref gives `''` in the old parse and `undefined` in the map, so it fails either way. A present ref compares the same sha. The two parses differ only when `ls-remote`'s tail-match returns more than one line for a single pattern, and then the map is the stricter of the two. Say this in the commit body so a reviewer doesn't count it as a behaviour change.

The helper lives in `repo` rather than `conduct.ts` so that the whole push rule (tries, waits and both looks) sits in the one file #1597 leaves alone. The `network.ts` docblock gets one paragraph covering both functions. It should cite #1125 for the look and say a push is never retried blind.

## What stays where it is

- `landNow`'s call keeps the position it has at `conduct.ts:4141`, inside the uninterruptible region described at `:4135-4137`. Change only the expression, not where the statement sits.
- `gitAskedEffect` shrinks to `(args) => Effect.result(gitHere(args))`. Its docblock at `:2551-2552` goes. Of the roughly thirty other callers (for example `:2575`, `:2587`, `:2901`), none passes a second argument, so nothing else moves.
- The sites keep reading `options.unreachableWaits ?? UNREACHABLE_WAITS`. Tests inject waits there, and the "Done when" asks for the push tests to pass unedited.

## How it's checked

All of this is covered by unit tests. The tests the ticket names are under `unit/` and run in `pnpm test`. Nothing here depends on `pnpm test:integration`. There is no new `async` function and no new `Effect.run*`, so `effect-ratchet.baseline.json` cannot go up.

Add one case to `packages/repo/unit/network.test.ts` that pins the in-try ordering at the `repo` level. A `push` fails `stale info`, then `settle`'s read fails `unreachable` once and then succeeds. The case asserts that `push` ran twice and the result is a success. That puts the guarantee in the package that now owns the rule, so it doesn't rest only on the conductor's test at `land-unreachable.test.ts:96`.
