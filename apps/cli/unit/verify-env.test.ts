/**
 * `verify run --env` (#1644): the flag refusals, and the claim that an environment is stopped on every way the
 * run can end. The stop is the environment port's release, run by the scope `verifyRun` holds; here a fake port
 * records it. Starting a real process is the integration half (`packages/verify/integration/environment.test.ts`).
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { EnvironmentFailed } from '@lingtai/verify/environment'
import { Effect, Fiber } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type EnvironmentPort, type VerifyOptions, enterEnvironment, verifyRun } from '../src/verify.ts'

const options = (over: Partial<VerifyOptions> = {}): VerifyOptions => ({
  script: '/nonexistent/script.md',
  base: null,
  env: 'web',
  project: null,
  keep: false,
  seed: null,
  out: null,
  ...over,
})

const world = () => {
  const out: string[] = []
  return { out, w: { log: (l: string) => out.push(l), err: (l: string) => out.push(l) } }
}

/** A port that records that it started and that it stopped. */
const fakePort =
  (events: string[], fail?: EnvironmentFailed): EnvironmentPort =>
  (run) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => events.push('start')),
        () =>
          Effect.sync(() => {
            run.log('port 4100 still held after stop')
            events.push('stop')
          }),
      )
      if (fail !== undefined) return yield* Effect.fail(fail)
      return { base: 'http://127.0.0.1:4100' }
    })

describe('the flags', () => {
  it('refuses neither --base nor --env', async () => {
    const { out, w } = world()
    expect(await Effect.runPromise(verifyRun(options({ env: null }), w))).toBe(2)
    expect(out.join('\n')).toContain('--base <url>')
  })
  it('refuses both', async () => {
    const { out, w } = world()
    expect(await Effect.runPromise(verifyRun(options({ base: 'http://x' }), w))).toBe(2)
    expect(out.join('\n')).toContain('give one')
  })
  it('refuses --seed, naming verify.seeds and SEED.md, with or without --env', async () => {
    const { out, w } = world()
    expect(await Effect.runPromise(verifyRun(options({ seed: './seed' }), w, fakePort([])))).toBe(2)
    expect(await Effect.runPromise(verifyRun(options({ seed: './seed', base: 'http://x' }), w))).toBe(2)
    expect(out.join('\n')).toContain('--seed is gone')
    expect(out.join('\n')).toContain('verify.seeds')
    expect(out.join('\n')).toContain('SEED.md')
  })
  it('refuses --keep and --project without --env', async () => {
    const { w } = world()
    expect(await Effect.runPromise(verifyRun(options({ env: null, base: 'http://x', keep: true }), w))).toBe(2)
    expect(await Effect.runPromise(verifyRun(options({ env: null, base: 'http://x', project: 'p' }), w))).toBe(2)
  })
})

describe('an environment is stopped on every exit', () => {
  let dir = ''
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'verify-env-unit-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })
  const enter = (events: string[], w: ReturnType<typeof world>['w'], fail?: EnvironmentFailed) =>
    enterEnvironment(fakePort(events, fail), {
      signal: new AbortController().signal,
      died: () => {},
      outDir: dir,
      world: w,
    })

  it('after a green body', async () => {
    const events: string[] = []
    const { w } = world()
    const got = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* enter(events, w)
        }),
      ),
    )
    expect(got).toMatchObject({ base: 'http://127.0.0.1:4100' })
    expect(events).toEqual(['start', 'stop'])
  })

  it('after a red result, which is a value the body returns', async () => {
    const events: string[] = []
    const { w } = world()
    const code = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* enter(events, w)
          return 1
        }),
      ),
    )
    expect(code).toBe(1)
    expect(events).toEqual(['start', 'stop'])
  })

  it('after a typed failure', async () => {
    const events: string[] = []
    const { w } = world()
    const r = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* enter(events, w)
          return yield* Effect.fail('boom')
        }),
      ).pipe(Effect.result),
    )
    expect(r._tag).toBe('Failure')
    expect(events).toEqual(['start', 'stop'])
  })

  it('after a defect', async () => {
    const events: string[] = []
    const { w } = world()
    const r = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* enter(events, w)
          return yield* Effect.die(new Error('defect'))
        }),
      ).pipe(Effect.exit),
    )
    expect(r._tag).toBe('Failure')
    expect(events).toEqual(['start', 'stop'])
  })

  it('after an interruption', async () => {
    const events: string[] = []
    const { w } = world()
    const fiber = Effect.runFork(
      Effect.scoped(
        Effect.gen(function* () {
          yield* enter(events, w)
          return yield* Effect.never
        }),
      ),
    )
    await new Promise((r) => setTimeout(r, 20))
    await Effect.runPromise(Fiber.interrupt(fiber))
    await new Promise((r) => setTimeout(r, 50))
    expect(events).toEqual(['start', 'stop'])
  })

  it('says the environment failed, with the step and the tail, and exits 2', async () => {
    const events: string[] = []
    const { out, w } = world()
    const fail = new EnvironmentFailed({
      step: 'start',
      message: 'start exited 1',
      tail: 'boom on line 3',
      interrupted: false,
    })
    const code = await Effect.runPromise(Effect.scoped(enter(events, w, fail)))
    expect(code).toBe(2)
    expect(out.join('\n')).toContain('environment failure: start — start exited 1')
    expect(out.join('\n')).toContain('boom on line 3')
    expect(events).toEqual(['start', 'stop'])
  })

  it('exits 130 when Ctrl+C was why it did not come up', async () => {
    const { w } = world()
    const fail = new EnvironmentFailed({ step: 'ready', message: 'interrupted', tail: '', interrupted: true })
    expect(await Effect.runPromise(Effect.scoped(enter([], w, fail)))).toBe(130)
  })

  it('writes the whole log, the stop notes included, to <out>/environment.log', async () => {
    const { w } = world()
    await Effect.runPromise(Effect.scoped(enter([], w)))
    expect(await readFile(join(dir, 'environment.log'), 'utf8')).toContain('port 4100 still held after stop')
  })
})
