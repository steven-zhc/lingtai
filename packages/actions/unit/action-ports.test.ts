/**
 * The action pipeline and the small action kinds as Effects (#1041): the promise
 * shapes are faces over one Effect implementation, and the two failure routes
 * the faces must keep — a throwing action is a `failed` verdict, a rejecting
 * `emit` is an escape — survive the move.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

import type { PortFailure } from '@lingtai/domain'
import { context, ROOT_CONTEXT, type Context, type ContextManager } from '@opentelemetry/api'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  fromPromiseAction,
  runActionPipelineEffect,
  type Action,
  type ActionContext,
  type ActionPort,
  type ActionResult,
} from '../src/action.ts'
import { newSink, withSink } from '../src/spans.ts'
import { makeWorktreeAction, type WorktreeActionDeps } from '../src/worktree-action.ts'
import { createWorktreeAction, promiseAction, runActionPipeline } from '../test/promise-actions.ts'

const ctx: ActionContext = { runId: 'pass-abc', onSha: 'a'.repeat(40), cwd: '/tmp/wt', env: {} }
const PASSED: ActionResult = { verdict: 'passed', evidence: 'ok', findings: [] }

const port = (name: string, run: () => Effect.Effect<ActionResult>): ActionPort => ({
  name,
  kind: 'run',
  yields: 'verdict',
  run,
})

describe('promiseAction and fromPromiseAction', () => {
  it('hands a factory-built action back as its own port', () => {
    const p = port('p', () => Effect.succeed(PASSED))
    expect(fromPromiseAction(promiseAction(p))).toBe(p)
  })

  it('copies name, kind and yields, and runs through the port', async () => {
    const p = port('p', () => Effect.succeed(PASSED))
    const a = promiseAction(p)
    expect([a.name, a.kind, a.yields]).toEqual(['p', 'run', 'verdict'])
    expect(await a.run(ctx)).toEqual(PASSED)
  })

  it('runs a hand-written action through its own run', async () => {
    let calls = 0
    const fake: Action = {
      name: 'fake',
      kind: 'run',
      yields: 'verdict',
      run: async () => {
        calls += 1
        return PASSED
      },
    }
    const lifted = fromPromiseAction(fake)
    expect(lifted).not.toBe(fake)
    expect(await Effect.runPromise(lifted.run(ctx))).toEqual(PASSED)
    expect(calls).toBe(1)
  })

  it('turns a hand-written action that throws synchronously into a did-not-finish crash', async () => {
    const fake: Action = {
      name: 'sync',
      kind: 'run',
      yields: 'verdict',
      run: () => {
        throw new Error('sync boom')
      },
    }
    const result = await runActionPipeline({ step: 'build', actions: [fake], context: ctx, emit: () => {} })
    expect(result.results[0]).toMatchObject({
      verdict: 'did-not-finish',
      interrupted: 'crash',
      evidence: 'the sync action threw: sync boom',
    })
  })
})

describe('a thrown port failure (#1689)', () => {
  const throwing = (error: Error): Action => ({
    name: 'ported',
    kind: 'run',
    yields: 'verdict',
    run: async () => {
      throw error
    },
  })
  const failure = (kind: string, retries: number, repair: string | null) =>
    Object.assign(new Error('HTTP 401'), { kind, row: null, repair, retries })
  const resultOf = async (error: Error) =>
    (await runActionPipeline({ step: 'review', actions: [throwing(error)], context: ctx, emit: () => {} })).results[0]

  it.each([
    ['lasting', failure('lasting', 0, 'gh auth login'), 0, 'gh auth login'],
    ['unknown after its retry', failure('unknown', 1, null), 1, null],
  ])('%s is failed with the environment, its words, retries and repair', async (_name, error, retries, repair) => {
    expect(await resultOf(error)).toMatchObject({
      verdict: 'failed',
      evidence: 'the ported action threw: HTTP 401',
      environment: {
        said: 'the ported action could not go on: HTTP 401',
        detail: 'HTTP 401',
        retries,
        repair,
      },
    })
  })

  it.each([
    ['unknown never retried', failure('unknown', 0, null)],
    ['transient', failure('transient', 3, null)],
    ['a plain error', new Error('HTTP 401')],
  ])('%s stays a crash', async (_name, error) => {
    expect(await resultOf(error)).toMatchObject({ verdict: 'did-not-finish', interrupted: 'crash' })
    expect(await resultOf(error)).not.toHaveProperty('environment')
  })
})

describe('runActionPipeline', () => {
  it('turns a rejecting dep into a did-not-finish crash and skips what follows', async () => {
    const deps: WorktreeActionDeps = { cut: () => Promise.reject(new Error('boom')) }
    const after: Action = { name: 'after', kind: 'run', yields: 'verdict', run: async () => PASSED }
    const result = await runActionPipeline({
      step: 'admit',
      actions: [createWorktreeAction({ name: 'wt', base: 'main', submodules: false }, deps), after],
      context: ctx,
      emit: () => {},
    })
    expect(result.ok).toBe(false)
    expect(result.failedAt).toBeNull()
    expect(result.didNotFinishAt).toMatchObject({ action: 'wt' })
    expect(result.results).toEqual([
      {
        action: 'wt',
        verdict: 'did-not-finish',
        interrupted: 'crash',
        evidence: 'the wt action threw: boom',
        findings: [],
      },
    ])
    expect(result.skipped).toEqual(['after'])
  })

  it('stops before the next action when a passed review could not restore the worktree (#1599)', async () => {
    let secondRan = false
    const first: Action = {
      name: 'first reviewer',
      kind: 'run',
      yields: 'verdict',
      run: async () => ({ ...PASSED, restoreFailed: 'the worktree could not be restored' }),
    }
    const second: Action = {
      name: 'second reviewer',
      kind: 'run',
      yields: 'verdict',
      run: async () => {
        secondRan = true
        return PASSED
      },
    }
    const result = await runActionPipeline({ step: 'review', actions: [first, second], context: ctx, emit: () => {} })
    expect(secondRan).toBe(false)
    expect(result.ok).toBe(false)
    expect(result.didNotFinishAt).toMatchObject({ action: 'first reviewer', because: 'worktree-not-restored' })
    expect(result.results[0]).toMatchObject({ verdict: 'passed', restoreFailed: 'the worktree could not be restored' })
    expect(result.skipped).toEqual(['second reviewer'])
  })

  describe('what a worktree that cannot be put back says about the environment (#1690)', () => {
    const stoppedWith = async (restoreFailure?: PortFailure) => {
      const first: Action = {
        name: 'first reviewer',
        kind: 'run',
        yields: 'verdict',
        run: async () => ({
          ...PASSED,
          restoreFailed: 'the worktree could not be restored',
          ...(restoreFailure === undefined ? {} : { restoreFailure }),
        }),
      }
      const second: Action = { name: 'second reviewer', kind: 'run', yields: 'verdict', run: async () => PASSED }
      return Effect.runPromise(
        runActionPipelineEffect({
          step: 'review',
          actions: [first, second].map(fromPromiseAction),
          context: ctx,
          emit: () => {},
          putBack: () => Effect.succeed('git reset refused it'),
        }),
      )
    }
    const failure: PortFailure = { kind: 'lasting', retries: 0, row: 'the token was revoked', repair: 'gh auth login' }

    it('carries environment for a lasting failure', async () => {
      const result = await stoppedWith(failure)
      expect(result.didNotFinishAt).toMatchObject({
        because: 'worktree-not-restored',
        environment: {
          said: expect.stringContaining('the token was revoked'),
          detail: 'the worktree could not be restored; git reset refused it',
          retries: 0,
          repair: 'gh auth login',
        },
      })
    })

    it('carries it for an unknown failure after its retry', async () => {
      const result = await stoppedWith({ ...failure, kind: 'unknown', retries: 1 })
      expect(result.didNotFinishAt?.environment).toBeDefined()
    })

    it('carries none for a spent transient failure, an unknown one not yet retried, or no fields', async () => {
      expect(
        (await stoppedWith({ ...failure, kind: 'transient', retries: 3 })).didNotFinishAt?.environment,
      ).toBeUndefined()
      expect(
        (await stoppedWith({ ...failure, kind: 'unknown', retries: 0 })).didNotFinishAt?.environment,
      ).toBeUndefined()
      expect((await stoppedWith()).didNotFinishAt?.environment).toBeUndefined()
    })
  })

  it('goes on to the next reviewer when the worktree is put back after a failed restore (#1599)', async () => {
    let secondRan = false
    const first: Action = {
      name: 'first reviewer',
      kind: 'run',
      yields: 'verdict',
      run: async () => ({ ...PASSED, restoreFailed: 'the worktree could not be restored' }),
    }
    const second: Action = {
      name: 'second reviewer',
      kind: 'run',
      yields: 'verdict',
      run: async () => {
        secondRan = true
        return PASSED
      },
    }
    const result = await Effect.runPromise(
      runActionPipelineEffect({
        step: 'review',
        actions: [first, second].map(fromPromiseAction),
        context: ctx,
        emit: () => {},
        putBack: () => Effect.succeed(null),
      }),
    )
    expect(secondRan).toBe(true)
    expect(result.ok).toBe(true)
  })

  it('rejects with the very error an emit rejected with', async () => {
    const error = new Error('append refused')
    const spent: Action = {
      name: 'spends',
      kind: 'run',
      yields: 'verdict',
      run: async () => ({ ...PASSED, spent: { cost: 1 } as never }),
    }
    await expect(
      runActionPipeline({
        step: 'build',
        actions: [spent],
        context: ctx,
        emit: () => Promise.reject(error),
      }),
    ).rejects.toBe(error)
  })

  it('runs the same pipeline as an Effect, over ports', async () => {
    const result = await Effect.runPromise(
      runActionPipelineEffect({
        step: 'build',
        actions: [port('one', () => Effect.succeed(PASSED)), port('two', () => Effect.die(new Error('x')))],
        context: ctx,
        emit: () => {},
      }),
    )
    expect(result.failedAt).toBeNull()
    expect(result.didNotFinishAt).toMatchObject({ action: 'two' })
    expect(result.results[1]!.evidence).toBe('the two action threw: x')
  })
})

describe('the deps of create<Kind>Action', () => {
  it('reads the dep when the action runs, not when it is built', async () => {
    const deps: WorktreeActionDeps = { cut: async () => ({ notCut: 'original' }) }
    const action = createWorktreeAction({ name: 'wt', base: 'main', submodules: false }, deps)
    deps.cut = async () => ({ head: 'b'.repeat(40), where: '/wt' })
    expect((await action.run(ctx)).verdict).toBe('passed')
  })

  it('make<Kind>Action takes Effect deps', async () => {
    const action = makeWorktreeAction(
      { name: 'wt', base: 'main', submodules: false },
      { cut: () => Effect.succeed({ asked: 'which?' }) },
    )
    expect(await Effect.runPromise(action.run(ctx))).toMatchObject({ verdict: 'needs-approval', evidence: 'which?' })
  })
})

describe('two passes at once (0122)', () => {
  // `@opentelemetry/api` ships no context manager of its own.
  const storage = new AsyncLocalStorage<Context>()
  const manager: ContextManager = {
    active: () => storage.getStore() ?? ROOT_CONTEXT,
    with: (c, fn, thisArg, ...args) => storage.run(c, () => fn.call(thisArg, ...args)),
    bind: (_c, target) => target,
    enable() {
      return this
    },
    disable() {
      return this
    },
  }
  beforeAll(() => {
    context.setGlobalContextManager(manager)
  })
  afterAll(() => {
    context.disable()
  })

  it('reports a failed action only to the sink of the pass it ran in', async () => {
    const failing = newSink()
    const passing = newSink()
    const slow = (name: string, result: ActionResult) =>
      port(name, () => Effect.promise(() => new Promise<void>((r) => setTimeout(r, 5))).pipe(Effect.as(result)))
    const pass = (sink: ReturnType<typeof newSink>, actions: ActionPort[]) =>
      context.with(withSink(context.active(), sink), () =>
        runActionPipeline({
          step: 'build',
          actions: actions.map((a) => promiseAction(a)),
          context: ctx,
          emit: () => {},
        }),
      )
    await Promise.all([
      pass(failing, [slow('a', { verdict: 'failed', evidence: 'no', findings: [] })]),
      pass(passing, [slow('b', PASSED), slow('c', PASSED)]),
    ])
    expect(failing.errored).toBe(true)
    expect(passing.errored).toBe(false)
  })
})
