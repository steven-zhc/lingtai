## Design note: #1711, deterministic clocking in `retry-reads.test.ts`

### Where it goes

Only `packages/github/unit/retry-reads.test.ts`. You rewrite `clocked` (`:55-82`) and the stub (`:44-53`). `flipped` (`:83-87`) and every test body keep their current assertions and numbers. Nothing changes under `packages/github/src` or `packages/env/src`.

### The decision the ticket leaves open: how the driver knows the effect is "waiting on the clock"

A tempting rule is "advance when a sleep is pending". That rule is wrong for this file. Every read runs inside a 60 s bound that wraps the whole retry loop. `client.ts:874` reads `Effect.timeoutOrElse(... retrying(retryRead(token, call)), { duration: READ_TIMEOUT, ... })`, and `client.ts:807` sets `READ_TIMEOUT = Duration.seconds(60)`. So a 60 s sleep is pending for the whole time a request is in flight. A driver that jumps to the next pending deadline while a 502 is still settling fires that timeout. You would get `'timed out'` with fewer requests, which is the same race in a new form.

The TestClock does not expose its sleep list. `sleeps` is a closure local in `node_modules/effect/src/testing/TestClock.ts:284`, and the returned object (`:494-505`) has only `adjust`, `setTime`, `sleep`, `withLive` and the time getters. So the test has to keep its own record of what the effect is doing. The rule:

**The driver advances the clock only when all of these hold:**
1. No stub answer is in flight.
2. Every answer that has settled has been followed by a reaction.
3. At least one sleep is recorded.

When it advances, it moves exactly to the earliest recorded deadline, never by a fixed step.

- **In flight:** the stub counts an answer from the `fetch` call until its promise settles. This covers the mint (`/access_tokens`) as well as the request, because the mint-retry test (`:199-210`) and the concurrent-mint test (`:273-284`) wait on the clock between mints. `githubJson` reads the body inside the same `tryPromise` as the `fetch` (`app.ts:334-335`: *"One `tryPromise` owns the signal from the request to the last byte of the body"*), so "the stub's promise settled" also means the body has been read.
- **Reaction:** a stub `fetch` call, a sleep recorded on the clock, or the end of the effect. Every settle the effect can see leads to exactly one of these:
  - a retry wait (`Effect.sleep(d)` at `packages/env/src/retry.ts:112`)
  - the rate-limit wait (`client.ts:825`)
  - the next request
  - a failure or success that ends the effect
- **Sleeps are recorded through a wrapper `Clock`,** which you provide around `eff` only. Its `sleep` records `now + d`, delegates to the TestClock's `sleep`, and removes the record when it exits, including on interruption. This works because `Effect.sleep` reads the clock from the fiber: `internal/effect.ts:6449-6450`, `clockWith((clock) => clock.sleep(...))`. The driver's own `TestClock.adjust` must stay outside the wrapper. `testClockWith` reads `fiber.getRef(Clock)` (`TestClock.ts` near `:590`), and inside the wrapper it would get the wrapper instead of the TestClock.
- **The driver waits on a promise that the hooks resolve,** not on `setTimeout(0)`. It wakes when the effect ends or when condition 1 and condition 2 both hold.

**Why this is deterministic:** the only work that depends on load is the stub's real promises, and conditions 1 and 2 cover them. Everything after a wake is covered by the TestClock itself. `adjust` waits for each fiber it wakes, and for every task that fiber schedules, to suspend before it returns (`TestClock.ts:395-400`: *"so `run` can wait for the woken fiber, and any fibers it resumes or forks, to suspend before checking the next sleep"*). A retry that calls `fetch` after a wake has therefore already raised the in-flight count by the time `adjust` returns. The JWT for the mint is signed synchronously (`app.ts:164-166`, `createSign`), so no promise sits before the first `fetch`.

**Start the effect inside a clock wake.** Fork `Effect.sleep(1 ms)` followed by `eff`, then call `adjust(1 ms)`. At the start, the 60 s timeout sleep may be recorded before the first `fetch`. If nothing has been called yet, conditions 1–3 would hold and the driver would jump to 60 s. Waking the effect through the clock means its run from the start to its first suspension is tracked by `adjust`, the same way a retry after a wake is. Take the start time after this kick-off.

**Seconds** is the clock's own elapsed time: the TestClock's `currentTimeMillisUnsafe()` at the end, minus the value taken after the kick-off, divided by 1000. Keep the `toBe` checks. Checking that the result is an integer is unnecessary, because every wait is whole seconds.

How each asserted number comes out of this:
- 0 s at `:130` and `:184`: the effect fails before any advance.
- 3 s at `:219`: `BOARD_RETRY_POLICY` is 1 s + 2 s (`retry.ts:33`). The earliest deadline is always a retry wait, never the 60 s bound.
- 42 s at `:224`: 2 + 10 + 30 s.
- 60 s at `:258`: after the third 502 and the 30 s wait, the fourth answer hangs, and the only recorded deadline left is the bound set at time 0.
- Retry-after 5 at `:178` is read from `lines`, not from seconds. It still holds, and seconds would read 5.

### The edges the ticket leaves to the design

- **A hanging answer has to be declared.** `:254` returns `new Promise<Response>(() => {})`. If that counted as in flight, the driver would wait forever. Give the stub a `hang` value: an answer that returns it counts as a reaction and never as in flight, and the stub returns the never-settling promise in its place. Change `:254` to use it. This is a change to the test's shape. The assertion stays the same.
- **No-wait tests still catch a sleep.** If code under test starts sleeping in the `:130` or `:184` case, the driver advances to that deadline, seconds becomes non-zero, and `toBe(0)` fails. That covers the "still fails if the code starts sleeping" edge with no extra check.
- **An effect that never finishes fails with a message; it does not hang.** If the driver is woken with the effect not ended, nothing in flight, no reaction owed and no sleep recorded, it fails with a message along the lines of *"the effect is parked on nothing the clock can end"* and interrupts the fiber. Also cap the number of advances (a few dozen; 42 s is three advances) with its own message. These are logic bounds, not real-time timeouts, so the *Watch out* row is respected.
- **The old safety net goes.** Remove the `i < 200` loop, the `seconds++` and the `setTimeout(r, 0)` entirely, as *Done when* asks.
- **Concurrency (`:273-284`).** Two callers share one mint sequence. While one waits on the mint and the other is parked, a settle that wakes both still produces at least one reaction, and the in-flight count blocks any advance until the second caller's `fetch` has settled. With the rule above, "owed" can be one counter that each reaction moves back towards zero, with a floor at zero.

### What is not checked here

Everything is unit-level; the integration half is not involved. The 20× loop and `HOME=/nonexistent pnpm test` in *Done when* are the checks. Because no part of the driver depends on how many macrotasks pass, a loop that is green under load is real evidence, not luck.
