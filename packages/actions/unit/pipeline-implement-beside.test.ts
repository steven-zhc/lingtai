/**
 * At `implement` the cases agent starts together with the implementer, and what it wrote is committed only once the
 * others have ended and passed (#1752). Where they did not pass its answer is thrown away; where it did not finish,
 * a person is told and no round is bought.
 */
import { Deferred, Effect, Fiber } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  runActionPipelineEffect,
  type ActionContext,
  type ActionPort,
  type ActionResult,
  type PipelineResult,
  NEEDS_INPUT,
} from '../src/action.ts'

const context: ActionContext = { runId: 'pass-abc', onSha: 'a'.repeat(40), cwd: '/tmp/wt', env: {} }
const PASSED: ActionResult = { verdict: 'passed', evidence: 'ok', findings: [] }

const port = (
  name: string,
  kind: ActionPort['kind'],
  run: (ctx: ActionContext) => Effect.Effect<ActionResult>,
): ActionPort => ({ name, kind, yields: 'verdict', run })

const run = (actions: readonly ActionPort[], step: 'implement' | 'design' = 'implement') =>
  runActionPipelineEffect({ step, actions, context, emit: () => {} })

const go = (eff: Effect.Effect<PipelineResult, unknown>) => Effect.runPromise(eff)

/** A cases agent that answers at once, then keeps (writes) only if it is told to once the others ended. */
const cases = (trace: string[], answer: ActionResult = PASSED): ActionPort =>
  port('cases', 'acceptance', (ctx) =>
    Effect.gen(function* () {
      trace.push('cases started')
      yield* Effect.yieldNow
      trace.push('cases answered')
      if (answer.verdict !== 'passed') return answer
      const keep = ctx.keepAfterOthers === undefined ? true : yield* ctx.keepAfterOthers
      if (keep) trace.push('cases kept')
      return answer
    }),
  )

const FAILED: ActionResult = { verdict: 'failed', evidence: 'refused', findings: [] }

/** The implementer: started, then held until `release`, then committed. */
const implementer = (trace: string[], release: Deferred.Deferred<void>, result: ActionResult = PASSED) =>
  port('implement', 'agent', () =>
    Effect.gen(function* () {
      trace.push('implement started')
      yield* Deferred.await(release)
      trace.push('implement committed')
      return result
    }),
  )

/** Runs the pipeline, lets the cases agent get as far as it can, then releases the implementer. */
const runReleasing = (actions: readonly ActionPort[], trace: string[], release: Deferred.Deferred<void>) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(run(actions))
    for (let i = 0; i < 50; i++) yield* Effect.yieldNow
    trace.push('released')
    yield* Deferred.succeed(release, undefined)
    return yield* Fiber.join(fiber)
  })

describe('the implement step runs the cases agent beside the implementer', () => {
  it('starts both before either has ended, and keeps the cases after the implementer’s commit', async () => {
    const trace: string[] = []
    const release = Deferred.makeUnsafe<void>()
    // Declared first, and still last in the results: the conductor lists it last, the pipeline does not depend on it.
    const result = await go(runReleasing([cases(trace), implementer(trace, release)], trace, release))
    expect(result.ok).toBe(true)
    // Both start before either ends, and before the implementer is released.
    expect(trace.slice(0, 2).sort()).toEqual(['cases started', 'implement started'])
    expect(trace.slice(2)).toEqual(['cases answered', 'released', 'implement committed', 'cases kept'])
    expect(result.results.map((r) => r.action)).toEqual(['implement', 'cases'])
  })

  it('never keeps the cases when the implementer did not pass, and answers as the implementer’s failure alone', async () => {
    const trace: string[] = []
    const release = Deferred.makeUnsafe<void>()
    const result = await go(runReleasing([implementer(trace, release, FAILED), cases(trace)], trace, release))
    expect(result.ok).toBe(false)
    expect(result.failedAt).toBe('implement')
    expect(result.didNotFinishAt).toBeNull()
    expect(trace).not.toContain('cases kept')
    // Its answer is set aside: no entry, so it cannot be the step's deciding action, and what it said is kept beside.
    expect(result.results.map((r) => r.action)).toEqual(['implement'])
    expect(result.skipped).toEqual(['cases'])
    expect(result.setAside).toMatchObject([{ action: 'cases', verdict: 'passed', evidence: 'ok' }])
  })

  it('keeps what a cases agent that did not finish said when the implementer failed too', async () => {
    const trace: string[] = []
    const release = Deferred.makeUnsafe<void>()
    const unreadable: ActionResult = {
      verdict: 'failed',
      evidence: 'twice unparseable',
      findings: [],
      unreadable: true,
    }
    const result = await go(
      runReleasing([implementer(trace, release, FAILED), cases(trace, unreadable)], trace, release),
    )
    expect(result.failedAt).toBe('implement')
    expect(result.setAside).toMatchObject([{ action: 'cases', verdict: 'failed', evidence: 'twice unparseable' }])
  })

  it('waits for the cases agent when the implementer fails first, instead of cutting it off', async () => {
    const trace: string[] = []
    const slow = port('cases', 'acceptance', (ctx) =>
      Effect.gen(function* () {
        trace.push('cases started')
        for (let i = 0; i < 100; i++) yield* Effect.yieldNow
        trace.push('cases answered')
        yield* ctx.keepAfterOthers ?? Effect.succeed(true)
        return PASSED
      }),
    )
    const result = await go(run([port('implement', 'agent', () => Effect.succeed(FAILED)), slow]))
    expect(result.failedAt).toBe('implement')
    expect(trace).toEqual(['cases started', 'cases answered'])
  })

  it('a cases agent that did not finish stops the step for a person, as the environment, and buys no round', async () => {
    const trace: string[] = []
    const release = Deferred.makeUnsafe<void>()
    const unreadable: ActionResult = {
      verdict: 'failed',
      evidence: 'twice wrote cases that do not parse',
      findings: [],
      unreadable: true,
    }
    const result = await go(runReleasing([implementer(trace, release), cases(trace, unreadable)], trace, release))
    expect(result.ok).toBe(false)
    expect(result.failedAt).toBeNull()
    expect(result.didNotFinishAt?.action).toBe('cases')
    expect(result.didNotFinishAt?.environment?.said).toContain('twice wrote cases that do not parse')
    // The implementer's own work stands in the results.
    expect(result.results.map((r) => [r.action, r.verdict])).toEqual([
      ['implement', 'passed'],
      ['cases', 'failed'],
    ])
  })

  it('a cases agent that asked reaches the person as a question, as at design', async () => {
    const trace: string[] = []
    const release = Deferred.makeUnsafe<void>()
    const asked: ActionResult = {
      verdict: 'did-not-finish',
      because: NEEDS_INPUT,
      evidence: 'missing test data',
      findings: [],
    }
    const result = await go(runReleasing([implementer(trace, release), cases(trace, asked)], trace, release))
    expect(result.askedAt?.action).toBe('cases')
    expect(result.didNotFinishAt).toBeNull()
  })

  it('hands the cases agent the design an action in front of the implementer read back, as the implementer gets it', async () => {
    const seen: { cases?: string | undefined; implementer?: string | undefined } = {}
    const brief = port('brief', 'file-brief', () =>
      Effect.succeed({ ...PASSED, document: 'SAVED NOTE', locator: 'design.md' }),
    )
    const result = await go(
      runActionPipelineEffect({
        step: 'implement',
        actions: [
          brief,
          port('implement', 'agent', (ctx) => Effect.sync(() => ((seen.implementer = ctx.design?.document), PASSED))),
          port('cases', 'acceptance', (ctx) => Effect.sync(() => ((seen.cases = ctx.design?.document), PASSED))),
        ],
        context: { ...context, design: { document: 'OLD NOTE' } },
        emit: () => {},
      }),
    )
    expect(result.ok).toBe(true)
    expect(seen).toEqual({ cases: 'SAVED NOTE', implementer: 'SAVED NOTE' })
  })

  it('does not start the cases agent when an action in front of the implementer stopped the step', async () => {
    const trace: string[] = []
    const result = await go(
      run([
        port('brief', 'file-brief', () => Effect.succeed(FAILED)),
        implementer(trace, Deferred.makeUnsafe()),
        cases(trace),
      ]),
    )
    expect(result.failedAt).toBe('brief')
    expect(trace).toEqual([])
    expect(result.skipped).toContain('cases')
  })

  it('leaves a design step as it was: one at a time, in order', async () => {
    const trace: string[] = []
    const result = await go(
      run(
        [
          port('shape it', 'agent', () => Effect.sync(() => (trace.push('shape it'), PASSED))),
          port('cases', 'acceptance', () => Effect.sync(() => (trace.push('cases'), PASSED))),
        ],
        'design',
      ),
    )
    expect(trace).toEqual(['shape it', 'cases'])
    expect(result.results.map((r) => r.action)).toEqual(['shape it', 'cases'])
  })
})
