/**
 * The actions at `design` that only answer run at the same time (#1702): `agent:` and `acceptance:` start together,
 * `file:` waits for the ones declared before it and keeps their answer, the commits land in declaration order, and
 * one that does not pass stops the rest.
 *
 * Every wait here is a `Deferred`, never a timer: a pipeline that ran the list one action at a time would not slow
 * down, it would deadlock, and the `timeout` turns that into a failure.
 */
import { Cause, Deferred, Effect, Exit, Fiber } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  NEEDS_INPUT,
  runActionPipelineEffect,
  type ActionContext,
  type ActionPort,
  type ActionResult,
  type PipelineResult,
} from '../src/action.ts'

const context: ActionContext = { runId: 'pass-abc', onSha: 'a'.repeat(40), cwd: '/tmp/wt', env: {} }

const PASSED: ActionResult = { verdict: 'passed', evidence: 'ok', findings: [] }
const FAILED: ActionResult = { verdict: 'failed', evidence: 'refused', findings: [] }

const port = (
  name: string,
  kind: ActionPort['kind'],
  run: (ctx: ActionContext) => Effect.Effect<ActionResult>,
): ActionPort => ({ name, kind, yields: 'verdict', run })

const run = (step: 'design' | 'implement', actions: readonly ActionPort[], ctx: ActionContext = context) =>
  runActionPipelineEffect({ step, actions, context: ctx, emit: () => {} }).pipe(Effect.timeout('3 seconds'))

const go = (eff: Effect.Effect<PipelineResult, unknown>) => Effect.runPromise(eff)

describe('the design step runs the answering agents together', () => {
  it('starts both at once: each waits for the other to have started', async () => {
    const shapeStarted = Deferred.makeUnsafe<void>()
    const casesStarted = Deferred.makeUnsafe<void>()
    const result = await go(
      run('design', [
        port('shape it', 'agent', () =>
          Effect.gen(function* () {
            yield* Deferred.succeed(shapeStarted, undefined)
            yield* Deferred.await(casesStarted)
            return { ...PASSED, document: 'NOTE' }
          }),
        ),
        port('keep the note', 'ticket', () => Effect.succeed(PASSED)),
        port('cases', 'acceptance', () =>
          Effect.gen(function* () {
            yield* Deferred.succeed(casesStarted, undefined)
            yield* Deferred.await(shapeStarted)
            return PASSED
          }),
        ),
      ]),
    )
    expect(result.ok).toBe(true)
    expect(result.results.map((r) => r.action)).toEqual(['shape it', 'keep the note', 'cases'])
  })

  it('hands file the agent’s document when the acceptance action finishes first, and commits note then cases', async () => {
    const casesAnswered = Deferred.makeUnsafe<void>()
    const commits: string[] = []
    let seen: string | undefined
    const result = await go(
      run('design', [
        port('shape it', 'agent', () =>
          Effect.gen(function* () {
            yield* Deferred.await(casesAnswered)
            return { ...PASSED, document: 'NOTE', locator: 'doc/note.md' }
          }),
        ),
        port('keep the note', 'ticket', (ctx) =>
          Effect.sync(() => {
            seen = ctx.design?.document
            commits.push('note')
            return PASSED
          }),
        ),
        port('cases', 'acceptance', (ctx) =>
          Effect.gen(function* () {
            yield* Deferred.succeed(casesAnswered, undefined)
            // Its answer is ready first; the commit is not its to make until the note's has been.
            yield* ctx.inTurn!(Effect.sync(() => commits.push('cases')))
            return PASSED
          }),
        ),
      ]),
    )
    expect(result.ok).toBe(true)
    expect(seen).toBe('NOTE')
    expect(commits).toEqual(['note', 'cases'])
    // The step still ends with the design agent’s document, as it does when the list runs in order.
    expect(result.results.find((r) => r.action === 'shape it')?.document).toBe('NOTE')
  })

  it('hands the actions after the batch the design, folded in declaration order', async () => {
    let after: string | undefined
    const result = await go(
      run('design', [
        port('shape it', 'agent', () => Effect.succeed({ ...PASSED, document: 'NOTE' })),
        port('cases', 'acceptance', () => Effect.succeed(PASSED)),
        port('run:after', 'run', (ctx) =>
          Effect.sync(() => {
            after = ctx.design?.document
            return PASSED
          }),
        ),
      ]),
    )
    expect(result.ok).toBe(true)
    expect(after).toBe('NOTE')
  })

  it('stops the others when one fails, and names it', async () => {
    const bothStarted = Deferred.makeUnsafe<void>()
    const started = new Set<string>()
    const reached: string[] = []
    let interrupted = false
    const result = await go(
      run('design', [
        port('shape it', 'agent', () =>
          Effect.gen(function* () {
            started.add('shape it')
            if (started.size === 2) yield* Deferred.succeed(bothStarted, undefined)
            yield* Deferred.await(bothStarted)
            return FAILED
          }),
        ),
        port('keep the note', 'ticket', () => Effect.sync(() => (reached.push('note'), PASSED))),
        port('cases', 'acceptance', (ctx) =>
          Effect.gen(function* () {
            started.add('cases')
            if (started.size === 2) yield* Deferred.succeed(bothStarted, undefined)
            yield* Deferred.await(bothStarted)
            yield* ctx.inTurn!(Effect.sync(() => reached.push('cases')))
            return PASSED
          }).pipe(Effect.onInterrupt(() => Effect.sync(() => void (interrupted = true)))),
        ),
        port('run:after', 'run', () => Effect.sync(() => (reached.push('after'), PASSED))),
      ]),
    )
    expect(result.ok).toBe(false)
    expect(result.failedAt).toBe('shape it')
    expect(result.skipped).toEqual(expect.arrayContaining(['keep the note', 'cases', 'run:after']))
    expect(result.results.map((r) => r.action)).toEqual(['shape it'])
    expect(interrupted).toBe(true)
    expect(reached).toEqual([])
  })

  it('stops the others when one asks, and the step stops for the person', async () => {
    const casesStarted = Deferred.makeUnsafe<void>()
    let interrupted = false
    const result = await go(
      run('design', [
        port('shape it', 'agent', () =>
          Deferred.await(casesStarted).pipe(
            Effect.andThen(Effect.never),
            Effect.onInterrupt(() => Effect.sync(() => void (interrupted = true))),
          ),
        ),
        port('cases', 'acceptance', () =>
          Deferred.succeed(casesStarted, undefined).pipe(
            Effect.as({
              verdict: 'did-not-finish',
              because: NEEDS_INPUT,
              evidence: 'which seed?',
              findings: [],
            } satisfies ActionResult),
          ),
        ),
      ]),
    )
    expect(result.ok).toBe(false)
    expect(result.askedAt?.action).toBe('cases')
    expect(result.didNotFinishAt).toBeNull()
    // `results[i]` belongs to `actions[i]`: the one cut off is an entry that did not finish, and the question is cases'.
    expect(result.skipped).toEqual([])
    expect(result.results.map((r) => [r.action, r.verdict])).toEqual([
      ['shape it', 'did-not-finish'],
      ['cases', 'did-not-finish'],
    ])
    expect(interrupted).toBe(true)
  })

  it('keeps results in step with actions when a later one stops the step first', async () => {
    const casesAsked = Deferred.makeUnsafe<void>()
    const actions = [
      port('shape it', 'agent', () => Deferred.await(casesAsked).pipe(Effect.andThen(Effect.never))),
      port('keep the note', 'ticket', () => Effect.succeed(PASSED)),
      port('cases', 'acceptance', () =>
        Deferred.succeed(casesAsked, undefined).pipe(
          Effect.as({
            verdict: 'did-not-finish',
            because: NEEDS_INPUT,
            evidence: 'which?',
            findings: [],
          } satisfies ActionResult),
        ),
      ),
    ]
    const result = await go(run('design', actions))
    expect(result.askedAt?.action).toBe('cases')
    expect(result.results.map((r) => r.action)).toEqual(['shape it', 'keep the note', 'cases'])
  })

  it('records what a cut-off acceptance action had already paid for', async () => {
    const events: unknown[] = []
    const casesWaiting = Deferred.makeUnsafe<void>()
    const spent = { turns: 1, usd: 0.5 } as never
    const result = await Effect.runPromise(
      runActionPipelineEffect({
        step: 'design',
        context,
        emit: (e) => void events.push(e),
        actions: [
          port('shape it', 'agent', () =>
            // Fails only after cases has started waiting for its turn.
            Deferred.await(casesWaiting).pipe(
              Effect.andThen(Effect.yieldNow),
              Effect.andThen(Effect.yieldNow),
              Effect.andThen(Effect.yieldNow),
              Effect.as(FAILED),
            ),
          ),
          port('cases', 'acceptance', (ctx) =>
            Deferred.succeed(casesWaiting, undefined).pipe(
              Effect.andThen(ctx.inTurn!(Effect.succeed(1), spent)),
              Effect.as(PASSED),
            ),
          ),
        ],
      }).pipe(Effect.timeout('3 seconds')),
    )
    expect(result.failedAt).toBe('shape it')
    expect(events).toEqual([
      { type: 'RunSpent', data: expect.objectContaining({ for: expect.objectContaining({ name: 'cases' }) }) },
    ])
  })

  it('raises a receipt the log refused while a cut-off acceptance action was recording what it spent', async () => {
    const casesWaiting = Deferred.makeUnsafe<void>()
    const spent = { turns: 1, usd: 0.5 } as never
    const exit = await Effect.runPromise(
      Effect.exit(
        runActionPipelineEffect({
          step: 'design',
          context,
          emit: () => Promise.reject(new Error('append refused')),
          actions: [
            port('shape it', 'agent', () =>
              Deferred.await(casesWaiting).pipe(
                Effect.andThen(Effect.yieldNow),
                Effect.andThen(Effect.yieldNow),
                Effect.andThen(Effect.yieldNow),
                Effect.as(FAILED),
              ),
            ),
            port('cases', 'acceptance', (ctx) =>
              Deferred.succeed(casesWaiting, undefined).pipe(
                Effect.andThen(ctx.inTurn!(Effect.succeed(1), spent)),
                Effect.as(PASSED),
              ),
            ),
          ],
        }).pipe(Effect.timeout('3 seconds')),
      ),
    )
    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true)
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(false)
    expect(Exit.isFailure(exit) && String(Cause.squash(exit.cause))).toContain('append refused')
  })

  it('raises the refused receipt even when a shutdown arrives while the cut-off action is recording it', async () => {
    const casesWaiting = Deferred.makeUnsafe<void>()
    const spent = { turns: 1, usd: 0.5 } as never
    let appendCalled!: () => void
    const called = new Promise<void>((r) => (appendCalled = r))
    let refuse!: () => void
    const refusal = new Promise<void>((_, reject) => (refuse = () => reject(new Error('append refused'))))
    const exit = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(
          runActionPipelineEffect({
            step: 'design',
            context,
            emit: () => (appendCalled(), refusal),
            actions: [
              port('shape it', 'agent', () =>
                Deferred.await(casesWaiting).pipe(
                  Effect.andThen(Effect.yieldNow),
                  Effect.andThen(Effect.yieldNow),
                  Effect.andThen(Effect.yieldNow),
                  Effect.as(FAILED),
                ),
              ),
              port('cases', 'acceptance', (ctx) =>
                Deferred.succeed(casesWaiting, undefined).pipe(
                  Effect.andThen(ctx.inTurn!(Effect.succeed(1), spent)),
                  Effect.as(PASSED),
                ),
              ),
            ],
          }),
        )
        yield* Effect.promise(() => called)
        // The shutdown arrives while the failed step waits for the cut-off action's append.
        const interrupting = yield* Effect.forkChild(Fiber.interrupt(fiber))
        yield* Effect.yieldNow
        refuse()
        yield* Fiber.await(interrupting)
        return yield* Fiber.await(fiber)
      }).pipe(Effect.timeout('3 seconds')),
    )
    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true)
    expect(Exit.isFailure(exit) && String(Cause.squash(exit.cause))).toContain('append refused')
  })

  it('does not turn the pipeline’s own interruption into a verdict', async () => {
    const bothStarted = Deferred.makeUnsafe<void>()
    const started = new Set<string>()
    const stopped: string[] = []
    const hold = (name: string, kind: ActionPort['kind']) =>
      port(name, kind, () =>
        Effect.gen(function* () {
          started.add(name)
          if (started.size === 2) yield* Deferred.succeed(bothStarted, undefined)
          return yield* Effect.never
        }).pipe(Effect.onInterrupt(() => Effect.sync(() => void stopped.push(name)))),
      )
    const exit = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(
          runActionPipelineEffect({
            step: 'design',
            actions: [hold('shape it', 'agent'), hold('cases', 'acceptance')],
            context,
            emit: () => {},
          }),
        )
        yield* Deferred.await(bothStarted)
        yield* Fiber.interrupt(fiber)
        return yield* Fiber.await(fiber)
      }).pipe(Effect.timeout('3 seconds')),
    )
    expect(stopped.sort()).toEqual(['cases', 'shape it'])
    // The interrupted pipeline ended in an interrupt, and carried no verdict.
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true)
  })

  it('runs the same list one action at a time at any other step', async () => {
    const events: string[] = []
    const one = (name: string, kind: ActionPort['kind']) =>
      port(name, kind, () =>
        Effect.gen(function* () {
          events.push(`${name}:start`)
          yield* Effect.yieldNow
          events.push(`${name}:end`)
          return PASSED
        }),
      )
    const result = await go(run('implement', [one('shape it', 'agent'), one('cases', 'acceptance')]))
    expect(result.ok).toBe(true)
    expect(events).toEqual(['shape it:start', 'shape it:end', 'cases:start', 'cases:end'])
  })

  it('runs a single agent at design as it always did', async () => {
    const events: string[] = []
    const result = await go(
      run('design', [
        port('shape it', 'agent', () => Effect.sync(() => (events.push('a'), { ...PASSED, document: 'N' }))),
        port('keep the note', 'ticket', (ctx) => Effect.sync(() => (events.push(ctx.design?.document ?? '-'), PASSED))),
      ]),
    )
    expect(result.ok).toBe(true)
    expect(events).toEqual(['a', 'N'])
    expect(result.skipped).toEqual([])
  })
})
