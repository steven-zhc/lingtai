import type { ToAppend } from '@lingtai/domain'
import type { EventStore } from '@lingtai/event-store'
import { type Context, Effect, Semaphore } from 'effect'

/**
 * **One writer for the attempt's stream** (#1752): a `Semaphore` with one permit, and every append to the log a pass
 * makes is one *append unit* run inside it — read the head, decide, append at that head.
 *
 * At `implement` the cases agent and the implementer run at once, and the stream has more than two writers in this
 * process: the hook server (`RunAwaitingInput`, `RunTouchedFile`), `recordPrompt`, the sandbox rows, the receipts and
 * `emit`. Each used to append at a version it had read or cached, so one write moved the head under another's cached
 * version and the other was refused (#1722) — or, for the hook server's flush, lost without a word.
 *
 * **Every new append to an attempt's stream goes through here**: a direct `store.append(runId, …)` reopens #1722
 * exactly when two actions overlap, which is when nobody is looking. What another process writes is still a version
 * conflict at the head read inside the permit, as it was before.
 */
export function makeAttemptWriter(
  store: EventStore,
  /** The fiber's services, so the promise-facing `append` below runs in the span of whoever made the writer. */
  services: Context.Context<never>,
): {
  /** Runs one append unit: nothing else of this writer's runs while it does. */
  readonly oneAtATime: <A>(unit: Effect.Effect<A>) => Effect.Effect<A>
  /**
   * The same store, whose `append` is one append unit: **the version it is given is replaced by the head read inside
   * the permit**. What a cached version guarded against was this process's own read-then-append writers (#1164), and
   * the permit is what removes that race. For the hook server and `recordPrompt`, which hold promises.
   */
  readonly store: EventStore
} {
  const writer = Semaphore.makeUnsafe(1)
  const oneAtATime = <A>(unit: Effect.Effect<A>): Effect.Effect<A> => writer.withPermits(1)(unit)
  const run = Effect.runPromiseWith(services as Context.Context<unknown>)
  const facing: EventStore = new Proxy(store, {
    get(target, key) {
      if (key !== 'append') {
        const value = Reflect.get(target, key, target) as unknown
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
      }
      return (stream: string, _expected: number, events: readonly ToAppend[]) =>
        run(
          oneAtATime(
            Effect.gen(function* () {
              const at = (yield* Effect.promise(() => target.read(stream))).length
              return yield* Effect.promise(() => target.append(stream, at, events))
            }),
          ),
        )
    },
  })
  return { oneAtATime, store: facing }
}
