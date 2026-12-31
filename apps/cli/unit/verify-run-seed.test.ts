/**
 * `verify run --env` runs a cases file's `given:` seeds (#1839). `verifyRun` itself stops at the browser, which is not
 * installed here, so each claim is pinned one layer down: the port per instance in `enterEnvironment`, the port a
 * recipe builds in `seedOverRecipe`, the runner's use of the port, and the refusal `--base` gives.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

import { verifyOf } from '@lingtai/recipe/settings'
import { type Browser, type Cookie, type Page, type Seed, type UseCase, parseCases, runCases } from '@lingtai/verify'
import { EnvironmentFailed, type RunningEnvironment } from '@lingtai/verify/environment'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  type EnvironmentPort,
  type SeedRun,
  type StartedEnvironment,
  baseSeed,
  enterEnvironment,
  seedOverRecipe,
} from '../src/verify.ts'

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'verify-run-seed-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const world = { log: () => {}, err: () => {} }
const seedRunOf = (stamp = 's'): Parameters<typeof enterEnvironment>[1]['seed'] => ({
  stamp,
  model: { ask: () => Effect.die('no model call here') },
  spent: () => Effect.void,
  signal: new AbortController().signal,
  onShellDown: () => {},
  onLogLost: () => {},
})

const taken =
  (note: string | null, cookies: readonly Cookie[] = []): Seed =>
  () =>
    Effect.succeed({ note, cookies, takenWhen: null })

/** A port whose every instance gets a `seed` that records what it was built with. */
const portOf = (built: SeedRun[], over: Partial<StartedEnvironment> = {}): EnvironmentPort => {
  let n = 0
  return () =>
    Effect.sync(() => {
      n += 1
      return {
        base: `http://127.0.0.1:${4100 + n}`,
        dir,
        seed: (run: SeedRun) => {
          built.push(run)
          return taken(`instance ${n}`)
        },
        ...over,
      }
    })
}

const enter = (port: EnvironmentPort) =>
  enterEnvironment(port, {
    signal: new AbortController().signal,
    died: () => {},
    outDir: dir,
    world,
    seed: seedRunOf(),
  })

describe('the port per instance', () => {
  it('a restart between two cases builds a second port, stamped apart, over the new instance', async () => {
    const built: SeedRun[] = []
    const got = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const e = yield* enter(portOf(built))
          if (typeof e === 'number') throw new Error('did not start')
          const first = e.seed
          const next = yield* e.between(1)
          return { first, next }
        }),
      ),
    )
    expect(built.map((b) => b.runStamp)).toEqual(['s', 's-1'])
    expect(built.every((b) => b.logDir === dir)).toBe(true)
    expect(got.next.base).toBe('http://127.0.0.1:4102')
    expect(got.next.seed).toBeDefined()
    expect(got.next.seed).not.toBe(got.first)
  })

  it('a reset that works keeps the port and removes the last case’s cookies.txt', async () => {
    const built: SeedRun[] = []
    await writeFile(join(dir, 'cookies.txt'), 'left by the last case')
    const got = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const e = yield* enter(portOf(built, { reset: Effect.void }))
          if (typeof e === 'number') throw new Error('did not start')
          const next = yield* e.between(1)
          return { first: e.seed, next }
        }),
      ),
    )
    expect(built).toHaveLength(1)
    expect(got.next.seed).toBe(got.first)
    await expect(import('node:fs/promises').then((f) => f.stat(join(dir, 'cookies.txt')))).rejects.toThrow()
  })

  it('a reset that fails is a restart, with a port over the new instance', async () => {
    const built: SeedRun[] = []
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const e = yield* enter(
            portOf(built, {
              reset: Effect.fail(new EnvironmentFailed({ step: 'reset', message: 'no', tail: '', interrupted: false })),
            }),
          )
          if (typeof e === 'number') throw new Error('did not start')
          yield* e.between(1)
        }),
      ),
    )
    expect(built).toHaveLength(2)
  })

  it('an environment that gives no seed port leaves the cases without one', async () => {
    const e = await Effect.runPromise(Effect.scoped(enter(() => Effect.succeed({ base: 'http://127.0.0.1:1' }))))
    expect(e).toMatchObject({ base: 'http://127.0.0.1:1' })
    expect((e as { seed?: Seed }).seed).toBeUndefined()
  })
})

const useCases = (text: string): UseCase[] => {
  const r = parseCases(text)
  if (!r.ok) throw new Error('bad cases')
  return r.useCases
}

describe('the runner with the entered port', () => {
  it('runs the seed: the step carries its note and the page gets its cookies', async () => {
    const sid: Cookie = {
      name: 'sid',
      value: 'abc',
      domain: '127.0.0.1',
      path: '/',
      expires: -1,
      httpOnly: true,
      secure: false,
    }
    const added: (readonly Cookie[])[] = []
    const page = {
      goto: () => Effect.succeed({ note: null, status: null }),
      url: () => 'http://x/',
      screenshot: () => Effect.succeed(new Uint8Array([1])),
      picture: (targets: readonly unknown[]) =>
        Effect.succeed({
          png: new Uint8Array([7]),
          width: 1280,
          height: 720,
          window: { left: 0, top: 0, right: 1280, bottom: 720 },
          boxes: targets.map(() => ({ left: 0, top: 0, right: 10, bottom: 10 })),
        }),
      unstyled: () => Effect.succeed(null),
      addCookies: (c: readonly Cookie[]) => Effect.sync(() => void added.push(c)),
    } as unknown as Page
    const browser: Browser = {
      useCase: (_n, body) =>
        body(page).pipe(Effect.map((value) => ({ value, trace: new Uint8Array([9]), traceError: null }))),
    }
    const seed: Seed = () => Effect.succeed({ note: 'the seed made Ann', cookies: [sid], takenWhen: null })
    const summary = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const e = yield* enterEnvironment(() => Effect.succeed({ base: 'http://x', seed: () => seed }), {
            signal: new AbortController().signal,
            died: () => {},
            outDir: dir,
            world,
            seed: seedRunOf(),
          })
          if (typeof e === 'number') throw new Error('did not start')
          return yield* runCases(useCases('## a\n- given: account —— a signed-in user'), {
            browser,
            model: { ask: () => Effect.die('unused') },
            spent: () => Effect.void,
            stash: () => Effect.succeed({ source: 's.png', path: '/s.png' }),
            write: () => Effect.void,
            base: e.base,
            signal: new AbortController().signal,
            runStamp: 't',
            ...(e.seed === undefined ? {} : { seed: e.seed }),
          })
        }),
      ),
    )
    expect(summary.results[0]!.steps[0]).toMatchObject({ status: 'passed', message: 'the seed made Ann' })
    expect(added).toEqual([[sid]])
  })
})

describe('a seed the seeds directory does not hold', () => {
  it('is broken naming it, for a recipe that sets no verify.seeds', async () => {
    // `verifyOf` defaults the directory: there is no recipe without one.
    const seeds = verifyOf({} as never).seeds
    expect(seeds).toBe('e2e/seeds')
    const environment: RunningEnvironment = { base: 'http://x', dir, ports: {}, processEnv: {}, cwd: dir } as never
    const seed = seedOverRecipe(
      { root: dir, seeds, seedModel: 'sonnet' },
      '10m',
      environment,
      { ...(seedRunOf() as object), runStamp: 's', logDir: dir } as SeedRun,
      { seedFiles: { list: () => Effect.succeed(null), read: () => Effect.succeed(null) } as never },
    )
    await mkdir(dir, { recursive: true })
    const exit = await Effect.runPromise(Effect.result(seed('ghost', 'a sentence')))
    expect(exit._tag).toBe('Failure')
    const message = (exit as { failure: { message: string } }).failure.message
    expect(message).toContain('no seed named "ghost" under verify.seeds')
    expect(message).not.toContain('no seed declared')
  })
})

describe('--base', () => {
  it('a given: is refused naming --env and lingtai seed run, never "no seed declared"', async () => {
    const exit = await Effect.runPromise(Effect.result(baseSeed('anything', 'a sentence')))
    expect(exit._tag).toBe('Failure')
    const message = (exit as { failure: { message: string } }).failure.message
    expect(message).toContain('--env')
    expect(message).toContain('lingtai seed run')
    expect(message).not.toContain('no seed declared')
  })
})

describe('a relative output directory', () => {
  it('reaches the seed port as an absolute logDir, for a shell started in another directory', async () => {
    const built: SeedRun[] = []
    await Effect.runPromise(
      Effect.scoped(
        enterEnvironment(portOf(built), {
          signal: new AbortController().signal,
          died: () => {},
          outDir: relative(process.cwd(), join(dir, 'run1')),
          world,
          seed: seedRunOf(),
        }),
      ),
    ).catch(() => {})
    expect(built[0]!.logDir).toBe(join(dir, 'run1'))
  })
})
