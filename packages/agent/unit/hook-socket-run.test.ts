import { Deferred, Effect, Fiber } from 'effect'
import { describe, expect, it } from 'vitest'

import { type Answer, type RunReply, createHookServer, runOutcome } from '../src/hook-socket.ts'

const line = (value: unknown) => JSON.stringify(value)

function serverWith(
  runDeclared?: (name: string) => Effect.Effect<RunReply>,
  onRun?: (runId: string, name: string, reply: RunReply, ms: number) => void,
) {
  const made = createHookServer(
    {
      socketPath: '/nowhere',
      ...(runDeclared === undefined ? {} : { runDeclared }),
      ...(onRun === undefined ? {} : { onRun }),
    },
    (effect) => Effect.runPromise(effect),
  )
  made.hook.register('r1', 0)
  return made
}

const done: RunReply = { ran: true, exitCode: 0, timedOut: false, output: 'ok' }

describe('a run request on the hook socket (#1848)', () => {
  it('answers a hook verdict while a command is still running, through the socket dispatch', async () => {
    const release = Effect.runSync(Deferred.make<void>())
    const { dispatch } = serverWith(() => Deferred.await(release).pipe(Effect.as(done)))
    const written: Answer[] = []
    const write = (reply: Answer) => void written.push(reply)
    const asked = new Set<Fiber.Fiber<void>>()

    const runFiber = dispatch(line({ runId: 'r1', run: 'test' }), Effect.runFork, write, asked)
    const hookFiber = dispatch(
      line({ runId: 'r1', payload: { hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: {} } }),
      Effect.runFork,
      write,
      asked,
    )
    await Effect.runPromise(Fiber.join(hookFiber))
    expect(written).toEqual([{ allow: true }])
    expect(runFiber.pollUnsafe()).toBeUndefined()

    Effect.runSync(Deferred.succeed(release, undefined))
    await Effect.runPromise(Fiber.join(runFiber))
    expect(written[1]).toMatchObject({ allow: true, ran: true, exitCode: 0, output: 'ok' })
  })

  it('tracks a run request however its JSON is spelled, and never a hook line', async () => {
    const { dispatch, hook } = serverWith(() => Effect.never)
    const asked = new Set<Fiber.Fiber<void>>()
    const write = () => {}
    const hookFiber = dispatch(line({ runId: 'r1', payload: {} }), Effect.runFork, write, asked)
    await Effect.runPromise(Fiber.join(hookFiber))
    expect(asked.size).toBe(0)

    const spelled = dispatch('{"runId":"r1","r\\u0075n":"test"}', Effect.runFork, write, asked)
    await Effect.runPromise(Effect.yieldNow)
    expect(asked.size).toBe(1)
    expect(hook.get('r1')?.running).toBe('test')

    // What the socket's close handler does with the set.
    for (const fiber of asked) await Effect.runPromise(Fiber.interrupt(fiber))
    await Effect.runPromise(Fiber.await(spelled))
    expect(hook.get('r1')?.running).toBeNull()
  })

  it('refuses an unknown run id as a hook request is, and never calls the handler', async () => {
    let calls = 0
    const { answer } = serverWith(() => Effect.sync(() => ((calls += 1), done)))
    const hook = await Effect.runPromise(answer(line({ runId: 'nope', payload: {} })))
    const run = await Effect.runPromise(answer(line({ runId: 'nope', run: 'test' })))
    expect(run).toEqual(hook)
    expect(run).toMatchObject({ allow: false, reason: expect.stringContaining('nope is not registered') })
    expect(calls).toBe(0)
  })

  it('refuses every run request when no handler was injected', async () => {
    const { answer } = serverWith()
    const run = await Effect.runPromise(answer(line({ runId: 'r1', run: 'test' })))
    expect(run).toMatchObject({ allow: false })
  })

  it('refuses a second request while one runs, and lets a third in once it has answered', async () => {
    const release = Effect.runSync(Deferred.make<void>())
    const logged: string[] = []
    const { answer } = serverWith(
      () => Deferred.await(release).pipe(Effect.as(done)),
      (_r, name, reply) => void logged.push(`${name} ${runOutcome(reply)}`),
    )
    const first = Effect.runFork(answer(line({ runId: 'r1', run: 'test' })))
    await Effect.runPromise(Effect.yieldNow)
    const second = await Effect.runPromise(answer(line({ runId: 'r1', run: 'lint' })))
    expect(second).toMatchObject({ allow: false, reason: expect.stringContaining('test is already running') })
    // The run log says why, not only that it was refused (#1921).
    expect(logged).toEqual([expect.stringMatching(/^lint refused: lingtai-hook: test is already running/)])
    Effect.runSync(Deferred.succeed(release, undefined))
    await Effect.runPromise(Fiber.join(first))
    const third = await Effect.runPromise(answer(line({ runId: 'r1', run: 'lint' })))
    expect(third).toMatchObject({ allow: true, ran: true })
  })

  it('interrupting the request interrupts the command, and frees the run', async () => {
    let interrupted = false
    const never = Effect.never.pipe(
      Effect.onInterrupt(() => Effect.sync(() => void (interrupted = true))),
      Effect.as(done),
    )
    const { answer, hook } = serverWith(() => never)
    const asked = Effect.runFork(answer(line({ runId: 'r1', run: 'test' })))
    await Effect.runPromise(Effect.yieldNow)
    await Effect.runPromise(Fiber.interrupt(asked))
    expect(interrupted).toBe(true)
    expect(hook.get('r1')?.running).toBeNull()
  })
})
