/**
 * `retryPort` — a port's small loop (0108 §24): retry by the *kind* of failure, within one bound.
 *
 * A transient failure gets one more try per wait the policy lists (daemon 2 s / 10 s / 30 s, board
 * 1 s / 2 s), an unknown one gets one more try, a lasting one none. **The bound is the sum of the
 * policy's waits** (daemon 42 s, board 3 s): before try *i* the wait is
 * `min(max(policy[i], retryAfter), policy[last], total − waited)`, where `retryAfter` is read only
 * from a 5xx. When the budget runs out the waits shrink to 0 but the tries do not — the count comes
 * from the policy's length and only waiting is bounded. Each try keeps its own timeout, on top.
 *
 * **Nesting (D2).** A loop wraps exactly one port call and never a call that itself retries, or the
 * waits multiply. A call made inside another loop or inside a recovery (`ls-remote` inside a push's
 * recovery, `landedAlready`'s fetch) runs once. The token keeps its own loop; a request's loop
 * re-reads the token each try and passes a token failure through (`seenOf` → `null`). A timeout
 * outside a loop stays and bounds the whole loop.
 *
 * **A rate limit is never retried here (D1)**: `seenOf` returns `null` for it and the client's
 * rate-limit lock answers.
 *
 * The loop holds no lock and no permit: a caller that needs one writes `retryPort(mirrorWrite(…))`,
 * so a wait never holds a permit (0122 §6). Interrupting the fiber interrupts the sleep, and no try
 * starts after it.
 */
import { portKind, type PortFailure, type PortSeen } from '@lingtai/domain'
import { Context, Duration, Effect, Result } from 'effect'

/** The waits before each more try. Its length is the number of tries; its sum is the bound. */
export const RetryPolicy = Context.Reference<ReadonlyArray<Duration.Duration>>('@lingtai/env/RetryPolicy', {
  defaultValue: () => [Duration.seconds(2), Duration.seconds(10), Duration.seconds(30)],
})

/** The board's shorter loop: two more tries within 3 s. */
export const BOARD_RETRY_POLICY: ReadonlyArray<Duration.Duration> = [Duration.seconds(1), Duration.seconds(2)]

export interface RetryLine {
  readonly port: PortSeen['port']
  readonly row: string | null
  /** The try about to be made, counted from 1 among the more tries. */
  readonly attempt: number
  /** The most more tries this kind of failure allows. */
  readonly of: number
  readonly wait: Duration.Duration
  /** What the port knows of the failure it is retrying: the request, and how it failed. Set by the port, not the loop. */
  readonly path?: string
  readonly status?: number
  readonly errno?: string | null
}

/** Told before each wait; the daemon writes a run-log line. Nothing by default. */
export const OnRetry = Context.Reference<(line: RetryLine) => Effect.Effect<void>>('@lingtai/env/OnRetry', {
  defaultValue: () => () => Effect.void,
})

/** The default error a loop ends with, for a port with no typed failure of its own. */
export class PortSpent extends Error {
  readonly failure: PortFailure
  override readonly cause: unknown
  constructor(failure: PortFailure, cause: unknown) {
    super(`${failure.kind} failure after ${failure.retries} retries${failure.row === null ? '' : ` (${failure.row})`}`)
    this.name = 'PortSpent'
    this.failure = failure
    this.cause = cause
  }
}

/**
 * Run `effect`, retrying by `portKind(seenOf(error))`. Without `spent` the error type gains `PortSpent`
 * (a lasting failure no longer reaches a handler for the port's own tagged error); a port that must
 * keep its own type passes `spent` and gets `E` back. `seenOf` returns null for an error that is
 * not this loop's, which leaves at once and unchanged. The error a loop ends with is
 * `spent(last, failure)` — a new error carrying the four fields, the last one as its cause.
 */
export function retryPort<A, E, R>(
  effect: Effect.Effect<A, E, R>,
  seenOf: (e: E) => PortSeen | null,
): Effect.Effect<A, E | PortSpent, R>
export function retryPort<A, E, R>(
  effect: Effect.Effect<A, E, R>,
  seenOf: (e: E) => PortSeen | null,
  spent: (last: E, failure: PortFailure) => E,
): Effect.Effect<A, E, R>
export function retryPort<A, E, R>(
  effect: Effect.Effect<A, E, R>,
  seenOf: (e: E) => PortSeen | null,
  spent: (last: E, failure: PortFailure) => E | PortSpent = (last, failure) => new PortSpent(failure, last),
): Effect.Effect<A, E | PortSpent, R> {
  return Effect.gen(function* () {
    const policy = yield* RetryPolicy
    const onRetry = yield* OnRetry
    const waits = policy.map((d) => Duration.toMillis(d))
    const total = Duration.toMillis(policy.reduce((a, b) => Duration.sum(a, b), Duration.zero))
    const last = waits[waits.length - 1] ?? 0
    let retries = 0
    let waited = 0
    for (;;) {
      const r = yield* Effect.result(effect)
      if (Result.isSuccess(r)) return r.success
      const error = r.failure
      const seen = seenOf(error)
      if (seen === null) return yield* Effect.fail(error)
      const k = portKind(seen)
      const limit = k.kind === 'transient' ? waits.length : k.kind === 'unknown' ? Math.min(1, waits.length) : 0
      if (retries >= limit) {
        return yield* Effect.fail(spent(error, { kind: k.kind, row: k.row, repair: k.repair, retries }))
      }
      const asked = Math.max(waits[retries] ?? 0, (k.retryAfter ?? 0) * 1000)
      const wait = Math.max(0, Math.min(asked, last, total - waited))
      waited += wait
      retries += 1
      const d = Duration.millis(wait)
      yield* onRetry({ port: seen.port, row: k.row, attempt: retries, of: limit, wait: d })
      yield* Effect.sleep(d)
    }
  })
}
