import { PortSpent } from '@lingtai/env'
import { Cause, Duration, Effect, Exit, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from 'vitest'

import { retryProjectionReads } from '../src/store-retry.ts'
import { ProjectionShapeError, type ProjectionsPort } from '../src/store.ts'

function run<A, E>(effect: Effect.Effect<A, E>) {
  const program = Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(effect)
    for (let i = 0; i < 60 && fiber.pollUnsafe() === undefined; i++) yield* TestClock.adjust(Duration.seconds(1))
    return yield* Effect.exit(Fiber.join(fiber))
  }).pipe(Effect.provide(TestClock.layer()))
  return Effect.runPromise(program as Effect.Effect<Exit.Exit<A, E>>)
}

const READS = [
  'checkpoint',
  'columnsOf',
  'lag',
  'lags',
  'tasks',
  'taskStates',
  'taskProjects',
  'backlog',
  'spend',
  'ticketReport',
  'landed',
] as const
const OTHERS = ['transact', 'advance', 'register', 'rewind', 'close'] as const

describe('retryProjectionReads', () => {
  it('retries each of the eleven reads and calls every other method once', async () => {
    const calls: Record<string, number> = {}
    const port: Record<string, unknown> = {}
    for (const name of [...READS, ...OTHERS])
      port[name] = () =>
        Effect.suspend(() => {
          calls[name] = (calls[name] ?? 0) + 1
          return Effect.die({ errcode: 5 })
        })
    const wrapped = retryProjectionReads(port as unknown as ProjectionsPort) as unknown as Record<
      string,
      () => Effect.Effect<unknown>
    >
    for (const name of READS) {
      const exit = await run(wrapped[name]!())
      expect(calls[name], name).toBe(4)
      const die = Exit.isFailure(exit) ? exit.cause.reasons.find(Cause.isDieReason) : undefined
      expect(die?.defect).toBeInstanceOf(PortSpent)
    }
    for (const name of OTHERS) {
      await run(wrapped[name]!())
      expect(calls[name], name).toBe(1)
    }
  })

  it('passes a ProjectionShapeError from tasks through untried', async () => {
    let calls = 0
    const typed = new ProjectionShapeError('tasks', [])
    const port = {
      tasks: () =>
        Effect.suspend(() => {
          calls += 1
          return Effect.fail(typed)
        }),
    } as unknown as ProjectionsPort
    const exit = await run(retryProjectionReads(port).tasks({} as never))
    expect(calls).toBe(1)
    expect(Exit.isFailure(exit) && exit.cause.reasons.some((r) => Cause.isFailReason(r) && r.error === typed)).toBe(
      true,
    )
  })
})
