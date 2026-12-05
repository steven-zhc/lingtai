/**
 * The store's reads, retried by kind (0108 §24, #1598).
 *
 * A read fails with a **defect** (`Effect.promise` / `Effect.sync`), and `retryPort`
 * retries typed failures. So a defect is lifted onto the error channel, run through
 * the loop, and put back as a defect: the driver's error, or a `PortSpent` carrying
 * it as `cause`. A typed failure and an interrupt pass through untouched.
 *
 * Only reads are wrapped. An append's outcome after a dropped connection is unknown,
 * and a statement inside a transaction may be retried inside one already aborted.
 *
 * **The board's policy** reaches these reads through `setStoreRetryPolicy`, kept on
 * `globalThis` like `observe.ts`'s observer: the promise faces each run their own
 * `Effect.runPromise` with an empty context, so `provideService` cannot reach them.
 */
import { retryPort, PortSpent, RetryPolicy } from '@lingtai/env'
import { Cause, Duration, Effect } from 'effect'

import { storeSeenOf } from './store-seen.ts'

const KEY = Symbol.for('lingtai.event-store.retryPolicy')
type Holder = { [KEY]?: ReadonlyArray<Duration.Duration> | undefined }

/** Install (or, with `undefined`, remove) the policy this process's store reads use. The board does; nothing else. */
export function setStoreRetryPolicy(policy: ReadonlyArray<Duration.Duration> | undefined): void {
  ;(globalThis as Holder)[KEY] = policy
}

class StoreDefect {
  readonly defect: unknown
  constructor(defect: unknown) {
    this.defect = defect
  }
}

/** `read`, retried by the kind of defect it dies with. */
export function retryStoreRead<A, E, R>(read: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
  const lifted = read.pipe(
    Effect.catchCause((cause): Effect.Effect<never, E | StoreDefect> => {
      const die = cause.reasons.find(Cause.isDieReason)
      if (die === undefined || Cause.hasInterrupts(cause)) return Effect.failCause(cause)
      return Effect.fail(new StoreDefect(die.defect))
    }),
  )
  const looped = retryPort(
    lifted,
    (e: E | StoreDefect) => (e instanceof StoreDefect ? storeSeenOf(e.defect) : null),
    (last, failure) => (last instanceof StoreDefect ? new StoreDefect(new PortSpent(failure, last.defect)) : last),
  )
  const settled = looped.pipe(
    Effect.catch((e: E | StoreDefect): Effect.Effect<never, E> =>
      e instanceof StoreDefect ? Effect.die(e.defect) : Effect.fail(e),
    ),
  )
  return Effect.suspend(() => {
    const policy = (globalThis as Holder)[KEY]
    return (policy === undefined ? settled : Effect.provideService(settled, RetryPolicy, policy)) as Effect.Effect<
      A,
      E,
      R
    >
  })
}

/** The four `EventsPort` reads, retried. */
export function retryReads<
  P extends {
    read: (...a: never[]) => Effect.Effect<unknown>
    head: (...a: never[]) => Effect.Effect<unknown>
    readTypes: (...a: never[]) => Effect.Effect<unknown>
    readAll: (...a: never[]) => Effect.Effect<unknown>
  },
>(port: P): P {
  const wrap = <F extends (...a: never[]) => Effect.Effect<unknown>>(f: F): F =>
    ((...a: Parameters<F>) => retryStoreRead(f(...a))) as F
  return {
    ...port,
    read: wrap(port.read.bind(port)),
    head: wrap(port.head.bind(port)),
    readTypes: wrap(port.readTypes.bind(port)),
    readAll: wrap(port.readAll.bind(port)),
  }
}
