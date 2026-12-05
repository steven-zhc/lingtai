import { PortSpent } from '@lingtai/env'
import { Cause, Duration, Effect, Exit, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { afterEach, describe, expect, it } from 'vitest'

import { retryReads, retryStoreRead, setStoreRetryPolicy } from '../src/store-retry.ts'
import { storeSeenOf } from '../src/store-seen.ts'

afterEach(() => setStoreRetryPolicy(undefined))

/** Runs `effect` under TestClock, stepping 1 s at a time until it settles. */
function run<A, E>(effect: Effect.Effect<A, E>) {
  const program = Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(effect)
    for (let i = 0; i < 60 && fiber.pollUnsafe() === undefined; i++) yield* TestClock.adjust(Duration.seconds(1))
    return yield* Effect.exit(Fiber.join(fiber))
  }).pipe(Effect.provide(TestClock.layer()))
  return Effect.runPromise(program as Effect.Effect<Exit.Exit<A, E>>)
}

/** A read that dies with each of `errors` in turn, then answers `rows`. */
function flaky(errors: unknown[], rows: string[] = ['row']) {
  const state = { calls: 0 }
  const effect = Effect.suspend(() => {
    const e = errors[state.calls]
    state.calls += 1
    return e === undefined ? Effect.succeed(rows) : Effect.die(e)
  })
  return { state, effect }
}

const dieOf = (exit: Exit.Exit<unknown, unknown>): unknown => {
  if (!Exit.isFailure(exit)) throw new Error('expected failure')
  const die = exit.cause.reasons.find(Cause.isDieReason)
  if (die === undefined) throw new Error('expected a defect')
  return die.defect
}

describe('storeSeenOf', () => {
  it('maps primary SQLite codes by name', () => {
    expect(storeSeenOf({ errcode: 5 }).sqliteCode).toBe('SQLITE_BUSY')
    expect(storeSeenOf({ errcode: (3 << 8) | 6 }).sqliteCode).toBe('SQLITE_LOCKED')
    expect(storeSeenOf({ errcode: 14 }).sqliteCode).toBe('SQLITE_CANTOPEN')
    expect(storeSeenOf({ errcode: 1 }).sqliteCode).toBeUndefined()
  })
  it('prefers an explicit sqlState down the chain over a wrapper code', () => {
    expect(storeSeenOf({ code: 'P2010', cause: { sqlState: '57P01' } }).sqlState).toBe('57P01')
  })
  it('reads an errno from the chain and ignores node ERR_ codes and messages', () => {
    expect(storeSeenOf({ cause: { code: 'ECONNRESET' } }).errno).toBe('ECONNRESET')
    expect(storeSeenOf({ errcode: 1, code: 'ERR_SQLITE_ERROR' }).errno).toBeUndefined()
    expect(storeSeenOf(new Error('Connection terminated unexpectedly')).errno).toBeUndefined()
  })
  it('survives a cause cycle', () => {
    const a: { cause?: unknown } = {}
    a.cause = a
    expect(storeSeenOf(a)).toEqual({ port: 'store' })
  })
})

describe('retryStoreRead', () => {
  it('retries SQLITE_BUSY twice then returns the rows', async () => {
    const { state, effect } = flaky([{ errcode: 5 }, { errcode: 5 }])
    const exit = await run(retryStoreRead(effect))
    expect(exit).toEqual(Exit.succeed(['row']))
    expect(state.calls).toBe(3)
  })
  it('retries a Postgres connection loss by sqlState and by errno', async () => {
    for (const e of [{ sqlState: '57P01' }, { cause: { code: 'ECONNRESET' } }]) {
      const { state, effect } = flaky([e, e])
      expect(await run(retryStoreRead(effect))).toEqual(Exit.succeed(['row']))
      expect(state.calls).toBe(3)
    }
  })
  it('dies at once on a lasting failure', async () => {
    const err = { errcode: 14 }
    const { state, effect } = flaky([err, err, err])
    const exit = await run(retryStoreRead(effect))
    expect(state.calls).toBe(1)
    const defect = dieOf(exit) as PortSpent
    expect(defect).toBeInstanceOf(PortSpent)
    expect(defect.failure).toMatchObject({ kind: 'lasting', retries: 0 })
    expect(defect.cause).toBe(err)
  })
  it('tries an unknown defect once more, and ends with D3’s fields and the original as cause, unmutated', async () => {
    const err = new Error('who knows')
    const { state, effect } = flaky([err, err, err])
    const defect = dieOf(await run(retryStoreRead(effect))) as PortSpent
    expect(state.calls).toBe(2)
    expect(defect).toBeInstanceOf(PortSpent)
    expect(defect.failure).toMatchObject({ kind: 'unknown', row: null, retries: 1 })
    expect(defect.cause).toBe(err)
    expect(Object.keys(err)).toEqual([])
  })
  it('spends a transient failure after the daemon policy’s three more tries', async () => {
    const err = { errcode: 5 }
    const { state, effect } = flaky([err, err, err, err, err])
    const defect = dieOf(await run(retryStoreRead(effect))) as PortSpent
    expect(state.calls).toBe(4)
    expect(defect.failure).toMatchObject({ kind: 'transient', row: 'sqlite-busy', retries: 3 })
  })
  it('passes a typed failure through untried', async () => {
    const typed = new Error('shape')
    const state = { calls: 0 }
    const effect = Effect.suspend(() => {
      state.calls += 1
      return Effect.fail(typed)
    })
    const exit = await run(retryStoreRead(effect))
    expect(state.calls).toBe(1)
    expect(Exit.isFailure(exit) && exit.cause.reasons.some((r) => Cause.isFailReason(r) && r.error === typed)).toBe(
      true,
    )
  })
  it('uses the installed board policy: waits 1 s and 2 s', async () => {
    setStoreRetryPolicy([Duration.seconds(1), Duration.seconds(2)])
    const err = { errcode: 5 }
    const { state, effect } = flaky([err, err, err])
    const defect = dieOf(await run(retryStoreRead(effect))) as PortSpent
    expect(state.calls).toBe(3)
    expect(defect.failure.retries).toBe(2)
  })
  it('starts no try after an interrupt', async () => {
    const { state, effect } = flaky([{ errcode: 5 }, { errcode: 5 }])
    const program = Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(retryStoreRead(effect))
      yield* TestClock.adjust(Duration.millis(10))
      yield* Fiber.interrupt(fiber)
      yield* TestClock.adjust(Duration.seconds(60))
    }).pipe(Effect.provide(TestClock.layer()))
    await Effect.runPromise(program)
    expect(state.calls).toBe(1)
  })
})

describe('retryReads', () => {
  it('retries the four reads and calls every other method exactly once', async () => {
    const calls: Record<string, number> = {}
    const boom = { errcode: 5 }
    const method = (name: string) => () =>
      Effect.suspend(() => {
        calls[name] = (calls[name] ?? 0) + 1
        return Effect.die(boom)
      })
    const port = {
      append: method('append'),
      appendAll: method('appendAll'),
      transact: method('transact'),
      read: method('read'),
      head: method('head'),
      readTypes: method('readTypes'),
      readAll: method('readAll'),
    }
    const wrapped = retryReads(port)
    for (const name of ['append', 'appendAll', 'transact'] as const) {
      await run(wrapped[name]())
      expect(calls[name]).toBe(1)
    }
    for (const name of ['read', 'head', 'readTypes', 'readAll'] as const) {
      await run(wrapped[name]())
      expect(calls[name]).toBe(4)
    }
  })
})
