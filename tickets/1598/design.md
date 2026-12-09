# #1598: design note

The ticket decides which reads are wrapped, how failures are classified, and the error a spent read ends with. This note covers four things it leaves to the builder: how the board's process gets the board policy, how a defect is lifted into `retryPort` and back out, how `seenOf` turns driver fields into a `PortSeen`, and where that `seenOf` lives so both `isBusy` copies can use it.

## 1. How the board's process gets the board policy

This is the decision the ticket doesn't make, and the obvious approach fails.

- **Providing `RetryPolicy` from the board does not reach these reads.** The board reads the log and the projections through promise faces: `eventStore`, `log`, `readTasks`, `readSpend`, … (for example `apps/board/src/lib/board.ts`, `apps/board/src/lib/task.ts`). Each face is its own `Effect.runPromise` inside the package (`packages/event-store/src/store-face.ts:36-48`), with an empty context. So `RetryPolicy` resolves to its default, which is the daemon's 2/10/30 s (`packages/env/src/retry.ts:28-30`). `Effect.provideService(RetryPolicy, BOARD_RETRY_POLICY)` is how the board passes the policy to the gh port (`apps/board/src/app/setup/repository/read/page.tsx:36`). It cannot reach a read whose `runPromise` happens inside `store-face.ts`.
- **A plain module-level setter does not work either.** `packages/event-store/src/observe.ts:10-12`: *"The observer is kept on `globalThis` because a host may load this module twice — Next bundles `instrumentation.ts` apart from the routes — and the one that installs must be the one the reads use."*
- **So: a store retry-policy seam on `globalThis`, built the same way as `observe.ts`.**
  - Add `setStoreRetryPolicy(policy | undefined)` in `@lingtai/event-store`, stored under a `Symbol.for('lingtai.event-store.retryPolicy')` key.
  - Both wrappers (events and projections) read it **when the read runs, not when the port is built**. If a policy is installed, wrap the loop in `Effect.provideService(RetryPolicy, policy)`. If not, leave the context alone, so the daemon's default (or an Effect caller's own `provideService`) applies.
  - The projector already depends on `@lingtai/event-store` (`packages/projector/package.json:19`), so it reads the same key and needs no copy.
- **Where the board installs it:** in `apps/board/src/instrumentation.ts`'s `register()`, after the `NEXT_RUNTIME` check (`:7`), unconditionally, as a dynamic import like the existing one at `:8`. It must not go inside `installTracing`: that runs the trace seams only when telemetry is configured (`apps/board/src/lib/trace-seams.ts:14-15`), and the policy has to hold without telemetry.
- **Nothing else installs it.** The daemon and the CLI keep the default.
- **Tests:**
  - A unit test installs the policy and asserts a transient read waits 1 s and 2 s under `TestClock`.
  - Every test that installs it clears it in `afterEach`, because `globalThis` outlives one test file in a vitest worker.
  - The `register()` wiring has no unit-level check: the Next server only starts in integration. State that in the commit rather than claim it is verified.

## 2. Lifting a defect into the loop and back out

`retryPort` retries typed failures (`retry.ts:96-100`). The reads fail with defects. Each wrapped method becomes:

1. **`Effect.catchCause` on the port call.** Lift the cause only when it holds a die and no interrupt, into a private `StoreDefect { defect }` placed on the error channel. Re-raise anything else unchanged: a typed failure (`ProjectionShapeError` from `tasks`/`landed`, `packages/projector/src/store.ts:445`, `:458`) or an interrupt.
   - Don't use `catchDefect`. Its docs say it *"recovers any cause that contains a defect"* (`effect@4.1.2/dist/Effect.d.ts:5332`), so a cause carrying both an interrupt and a die would start another try after an interrupt. `retry.ts:21-22` promises *"no try starts after it"*.
2. **`retryPort(lifted, seenOf, spent)`.**
   - `seenOf` returns `null` for anything that is not a `StoreDefect`, so a typed error passes through as the overload at `retry.ts:77-81` promises.
   - `spent` is `(last, failure) => new StoreDefect(new PortSpent(failure, last.defect))`. `PortSpent` (`retry.ts:55-64`) is #1595's D3 error: a new `Error` whose `failure` holds the four fields and whose `cause` is the driver's error itself, never the `StoreDefect`. `portFailureOf` already reads that shape (`packages/domain/src/failure/port.ts:300-313`).
3. **`Effect.catch` on `StoreDefect` → `Effect.die(e.defect)`.** Only typed errors remain after that.

Other points about the wrapper:

- **Effect types stay the same.** `read` is still `Effect<Envelope[]>`, and `tasks` still fails with `ProjectionShapeError`, so no caller changes.
- **It is `Effect.gen` and pipes, with no `async` and no `Effect.run*`.** The ratchet is untouched.
- **The projector's permit is taken per try.** On SQLite, `read` takes the transaction permit inside the port method (`packages/projector/src/sqlite.ts:490-493`). Because the wrapper sits outside the method, the sleep between tries holds no permit, as `retry.ts:20-21` requires.
- **The refusal of a read inside a reducer's own transaction is retried once.** It dies before asking for the permit (`sqlite.ts:493`), and the ticket decided it gets one more try. The wait is 1–2 s while that transaction stays open, then it is refused again. That is accepted, not a bug to fix here.
- **No nested loops (D2, `retry.ts:11-15`).** The only other loops nearby are `BEGIN IMMEDIATE`'s timer (`projector/src/sqlite.ts:512-528`) and the waker's (`event-store/src/sqlite.ts:430-445`). Both are inside methods that are never wrapped.

## 3. `seenOf`: from driver fields to `PortSeen`

- **`PortSeen` holds names, not numbers.** `sqliteCode` is a string, and the rows compare `'SQLITE_BUSY'`, `'SQLITE_LOCKED'` and `'SQLITE_CANTOPEN'` (`port.ts:111`, `:233`). `node:sqlite` hands over a numeric `errcode`, read with `& 0xff` as both `isBusy` copies already do (`event-store/src/sqlite.ts:148-153`). So map the primary code: 5 → `SQLITE_BUSY`, 6 → `SQLITE_LOCKED`, 14 → `SQLITE_CANTOPEN`. Leave any other code unset, which makes it `unknown`.
- **Walk the `cause` chain** up to 8 levels with a seen-set, as `isVersionConflict` does (`event-store.ts:222-230`). Build one `PortSeen` from the whole chain, `port: 'store'`.
- **An explicit `sqlState` field anywhere in the chain beats a `code`-derived one.**
  - `isVersionConflict` takes `sqlState ?? code` level by level, which is fine for one exact match.
  - For classification it is not: an ORM wrapper's own five-character `code` near the top of the chain would hide the driver's `sqlState: '57P01'` further down.
  - The comment at `event-store.ts:212-216` says the driver's error is *"a `SqlQueryError` carrying `sqlState`"*, *"the `cause` of whatever the ORM throws"*.
  - So: take the first explicit `sqlState` in the chain. Only if there is none, take the first `code` that is exactly five characters of `[0-9A-Z]` as the SQLSTATE.
- **Where the projector's errors come from.** On Postgres the projector uses raw `pg` (`projector/src/postgres.ts:327-335`, read through `codeOf`), so its codes arrive as `code` with no wrapper.
- **A string `code` is an errno only when it starts with `E` and does not start with `ERR_`.**
  - Example: `{ cause: { code: 'ECONNRESET' } }` gives errno `ECONNRESET`, which matches `errno-ECONNRESET` (`port.ts:92`).
  - The `ERR_` exclusion exists because `node:sqlite` errors also carry Node's own `code: 'ERR_SQLITE_ERROR'` beside `errcode`. A bare "starts with `E`" rule would put that in `errno`. It would match no row, but it would be a false signal in a field the rows read.
  - Every errno row name is longer than five characters, so the SQLSTATE rule and the errno rule cannot claim the same row's value.
- **Message text is never read** (ticket, Edges).
  - `pg`'s *"Connection terminated unexpectedly"* is a plain `Error` with no code, so it is `unknown` and gets one try, not three.
  - That is the price of not matching messages, and it is the ticket's choice. Don't add a text row.
  - Whether drops actually arrive that way is settled by the spent defect's `failure.row` (`null`) and its `cause`'s fields in whatever logged it. That is not this change's question.
- **Decode errors are also defects.** `toEnvelope` throws on a row it cannot decode, inside the same promise (`event-store.ts:563`). It carries no code, so it gets one more try and then dies as a `PortSpent` whose `cause` is the original error. That matches the ticket's `unknown` rule. Mention it in the commit so nobody reads it as a regression.

## 4. Where `seenOf` lives, and the two `isBusy` copies

- **Put it in a new file in `packages/event-store/src/`** (for example `store-seen.ts`), pure and loading nothing.
- **Publish it as a subpath** in `package.json`'s `exports`, next to `./store` and `./sqlite`. The projector's `sqlite.ts` then imports it without going through the barrel.
- **The two wrappers go beside it or in their own files.** The events wrapper is in event-store; the projections wrapper is in the projector and imports `seenOf`.
- **Both `isBusy` copies become one rule:** `portKind(storeSeenOf(err)).row === 'sqlite-busy'`.
  - Call sites: `event-store/src/sqlite.ts:430`, `:445` and `projector/src/sqlite.ts:522`.
  - Delete the private functions and their `SQLITE_BUSY`/`SQLITE_LOCKED` constants. Check each constant has no other reader first.
  - Behaviour is unchanged: that row is exactly BUSY or LOCKED (`port.ts:111`).

## Applying it

- **Event store, Postgres.** `choose.ts:103` becomes `const events = retryReads(makePostgresEvents(db))`.
- **Event store, SQLite.** `choose.ts:132` gets the same wrapper.
- **`log` needs no change.** It is already built over `events` at `:108` and `:141`, and `deferredEvents` (`:179-189`) forwards to the wrapped port.
- **Projections.** In `packages/projector/src/choose.ts`, wrap both branches inside `openProjections` (`:59-75`). That covers the process's shared port (`:101-105`) and the per-`url` port `withStoreFrom` opens (`:126`), because both come from `openProjections`. `withStoreFrom`'s injected fake opener stays unwrapped, as a test seam should.
- **`OnRetry`:**
  - The wrappers call `retryPort` with `port: 'store'` and set no `path`.
  - No `OnRetry` is installed by this ticket, so nothing new is written to a run log. Nothing in the log will show a store retry.
  - Evidence that a read was retried and then spent is the defect's `failure.retries`, wherever it is printed.

## Verification

Everything is checked at unit level with a fake port under `TestClock`. The Done-when cases need nothing more, plus:

- **Interrupt test:** fork a read, adjust into the first wait, interrupt, and assert the fake was called once.
- **Board policy test:** see §1.
- **Mixed-chain test:** `{ code: 'P2010', cause: { sqlState: '57P01' } }` is classified transient, which pins the `sqlState`-first rule.
- **Never-retried test:** `checkpoint`'s siblings `advance`/`register`/`rewind` called once on `{ errcode: 5 }`, next to the ticket's `append`/`appendAll`/`transact` case.

Run `pnpm typecheck` and `HOME=/nonexistent pnpm test`. The store contract suite builds stores directly, not through `choose.ts`, so it says nothing either way, and `pnpm test:integration` is not needed.

One gap stays open until the integration run after the merge: that the board's `register()` actually installs the policy in the process its routes run in. The unit claim that stands in for it is that the wrapper reads the `globalThis` key at call time, the same mechanism `observe.ts` already relies on.

No ADR changes. This applies 0108 §24 as #1595 wrote it and contradicts nothing.
