import type { PortSeen } from '@lingtai/domain'
import { Clock, Duration, Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from 'vitest'

import { BOARD_RETRY_POLICY, OnRetry, PortSpent, RetryPolicy, retryPort } from '../src/retry.ts'

class Boom extends Error {
  readonly seen: PortSeen | null
  constructor(seen: PortSeen | null) {
    super('boom')
    this.seen = seen
  }
}
const seenOf = (e: Boom) => e.seen

/** Runs `effect` under TestClock, stepping 1 s at a time. `waits` is what OnRetry reported; elapsed time is read from `counted`'s `at`. */
function run<A>(effect: Effect.Effect<A, Boom | PortSpent>, policy?: ReadonlyArray<Duration.Duration>) {
  const waits: number[] = []
  const program = Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(effect)
    for (let i = 0; i < 60 && fiber.pollUnsafe() === undefined; i++) {
      yield* TestClock.adjust(Duration.seconds(1))
    }
    return yield* Effect.exit(Fiber.join(fiber))
  }).pipe(
    Effect.provideService(OnRetry, (l) =>
      Effect.sync(() => {
        waits.push(Duration.toMillis(l.wait) / 1000)
      }),
    ),
    Effect.provide(TestClock.layer()),
    (e) => (policy ? Effect.provideService(e, RetryPolicy, policy) : e),
  ) as Effect.Effect<import('effect').Exit.Exit<A, Boom | PortSpent>>
  return Effect.runPromise(program).then((exit) => ({ exit, waits }))
}

const counted = (seen: PortSeen | null) => {
  const state = { tries: 0, last: new Boom(seen), at: [] as number[] }
  const effect = Effect.gen(function* () {
    state.tries += 1
    // The TestClock's own time at each try, in seconds: what the loop really slept, not what it reported.
    state.at.push((yield* Clock.currentTimeMillis) / 1000)
    return yield* Effect.fail(state.last)
  })
  return { state, effect }
}

const failureOf = (exit: import('effect').Exit.Exit<unknown, Boom | PortSpent>) => {
  if (exit._tag !== 'Failure') throw new Error('expected failure')
  const e = (exit.cause as unknown as { reasons: { error: unknown }[] }).reasons[0]?.error
  return e as PortSpent & Boom
}

describe('retryPort', () => {
  it('a 503 with retry-after 5 waits 5, 10, 27 on the daemon policy and ends in spent with retries 3', async () => {
    const { state, effect } = counted({ port: 'github', status: 503, retryAfter: 5 })
    const { exit, waits } = await run(retryPort(effect, seenOf))
    expect(waits).toEqual([5, 10, 27])
    expect(state.at).toEqual([0, 5, 15, 42])
    expect(state.tries).toBe(4)
    const e = failureOf(exit)
    expect(e).toBeInstanceOf(PortSpent)
    expect(e.failure).toEqual({ kind: 'transient', row: 'server-error', repair: null, retries: 3 })
    expect(e.cause).toBe(state.last)
  })

  it('keeps the tries when the budget runs out: retry-after 30 waits 30, 12, 0', async () => {
    const { state, effect } = counted({ port: 'github', status: 503, retryAfter: 30 })
    const { waits } = await run(retryPort(effect, seenOf))
    expect(waits).toEqual([30, 12, 0])
    expect(state.at).toEqual([0, 30, 42, 42])
    expect(state.tries).toBe(4)
  })

  it('the board policy retries twice within 3 s', async () => {
    const { state, effect } = counted({ port: 'github', status: 503, retryAfter: 5 })
    const { waits, exit } = await run(retryPort(effect, seenOf), BOARD_RETRY_POLICY)
    expect(waits).toEqual([2, 1])
    expect(state.at).toEqual([0, 2, 3])
    expect(state.tries).toBe(3)
    expect(failureOf(exit).failure.retries).toBe(2)
  })

  it('a lasting failure runs once and carries kind lasting, retries 0', async () => {
    const { state, effect } = counted({ port: 'gh', errno: 'ENOENT' })
    const { exit, waits } = await run(retryPort(effect, seenOf))
    expect(state.tries).toBe(1)
    expect(waits).toEqual([])
    expect(failureOf(exit).failure).toMatchObject({ kind: 'lasting', row: 'gh-missing', retries: 0 })
  })

  it('an unknown failure runs twice', async () => {
    const { state, effect } = counted({ port: 'gh' })
    const { exit } = await run(retryPort(effect, seenOf))
    expect(state.tries).toBe(2)
    expect(state.at).toEqual([0, 2])
    expect(failureOf(exit).failure).toMatchObject({ kind: 'unknown', retries: 1 })
  })

  it('seenOf null passes the error through untouched, on the first try and on a later one', async () => {
    const first = counted(null)
    const a = await run(retryPort(first.effect, seenOf))
    expect(first.state.tries).toBe(1)
    expect(failureOf(a.exit)).toBe(first.state.last)

    let n = 0
    const later = Effect.suspend(() => {
      n += 1
      return Effect.fail(new Boom(n === 1 ? { port: 'github', status: 502 } : null))
    })
    const b = await run(retryPort(later, seenOf))
    expect(n).toBe(2)
    expect(failureOf(b.exit)).not.toBeInstanceOf(PortSpent)
  })

  it('a try that succeeds ends the loop', async () => {
    let n = 0
    const eff = Effect.suspend(() =>
      ++n < 3 ? Effect.fail(new Boom({ port: 'github', status: 500 })) : Effect.succeed('ok'),
    )
    const { exit } = await run(retryPort(eff, seenOf))
    expect(exit._tag).toBe('Success')
    expect(n).toBe(3)
  })

  it('interrupting during a wait starts no further try', async () => {
    const { state, effect } = counted({ port: 'github', status: 502 })
    const program = Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(retryPort(effect, seenOf))
      yield* TestClock.adjust(Duration.seconds(1))
      // Still inside the first 2 s wait: nothing has been retried yet.
      expect(state.tries).toBe(1)
      yield* Fiber.interrupt(fiber)
      yield* TestClock.adjust(Duration.seconds(100))
    }).pipe(Effect.provide(TestClock.layer()))
    await Effect.runPromise(program)
    expect(state.tries).toBe(1)
  })
})
