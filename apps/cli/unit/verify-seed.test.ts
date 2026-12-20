/**
 * `lingtai seed run` (#1704) over a fake recipe, environment, browser, runner and model: what it chooses, what it
 * starts, when it holds, and that the environment is released before the exit code is handed back.
 */
import { mkdirSync, rmSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Model, ModelAnswer, RunSummary, SeedEntry } from '@lingtai/verify'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  type SeedParts,
  type VerifySeedOptions,
  chooseEnvironment,
  chooserPrompt,
  storageStateOf,
  seedListing,
  seedShow,
  tailOf,
  verifySeed,
} from '../src/verify-seed.ts'
import { runCli } from '../test/cli.ts'

const SPEC = { workdir: '.', start: 'serve', ready: 'http://127.0.0.1:1/', timeout: '1s' } as never

const seedMd = (name: string, description: string): string =>
  `---\nname: ${name}\ndescription: ${description}\nrun: make\ntaken-if: check\n---\nrun it\n`

/** Two seeds and one that is refused, as the checkout's `seeds/` directory would hold them. */
const SEED_FILES: Record<string, string> = {
  '/repo/seeds/empty-cart/SEED.md': seedMd('empty-cart', 'a signed-in user with an empty cart'),
  '/repo/seeds/two-orders/SEED.md': seedMd('two-orders', 'a signed-in admin with two open orders'),
  '/repo/seeds/broken/SEED.md': 'no frontmatter here',
}

const seedFiles = {
  list: () => Effect.succeed(Object.keys(SEED_FILES).map((f) => f.replace(/\/SEED\.md$/, ''))),
  read: (file: string) => Effect.succeed(SEED_FILES[file] ?? null),
} as unknown as NonNullable<SeedParts['seedFiles']>

const facts = (environments: Record<string, unknown> = { web: SPEC }) => ({
  project: 'o/r',
  root: '/repo',
  environments: environments as never,
  seeds: 'seeds',
  seedModel: 'seed-model',
})

interface Seen {
  events: string[]
  started: number
  chooserOpened: number
  asked: number
  out: string[]
  err: string[]
}

const answerOf = (answer: unknown): ModelAnswer => ({ answer, costUsd: 0.01, failure: null })
const outage: ModelAnswer = { answer: null, costUsd: null, failure: 'never-started: You have hit your limit' }

const summary = (status: 'passed' | 'failed' | 'broken', message: string | null): RunSummary => ({
  end: 'finished',
  results: [{ name: 'x', line: 0, status, message, steps: [], trace: null, start: 0, stop: 1 }] as never,
})

let work: string
beforeEach(async () => {
  work = await mkdtemp(join(tmpdir(), 'verify-seed-'))
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(work, { recursive: true, force: true })
})

const setup = (
  choice: unknown,
  over: Partial<SeedParts> = {},
  ran: (deps: Parameters<SeedParts['runCases']>[1], abort: AbortController) => Effect.Effect<RunSummary> = () =>
    Effect.succeed(summary('passed', null)),
  facts_: ReturnType<typeof facts> = facts(),
) => {
  const seen: Seen = { events: [], started: 0, chooserOpened: 0, asked: 0, out: [], err: [] }
  const abort = new AbortController()
  const world = { log: (l: string) => void seen.out.push(l), err: (l: string) => void seen.err.push(l) }
  const model: Model = { ask: () => Effect.sync(() => (seen.asked++, answerOf(choice))) }
  const parts: SeedParts = {
    recipe: () => Effect.succeed(facts_),
    startEnvironment: (() =>
      Effect.acquireRelease(
        Effect.sync(() => {
          seen.started += 1
          seen.events.push('started')
          return { base: 'http://127.0.0.1:1', dir: join(work, 'run-dir'), ports: {}, processEnv: {}, cwd: work }
        }),
        () => Effect.sync(() => void seen.events.push('stopped')),
      )) as unknown as SeedParts['startEnvironment'],
    launchBrowser: (() =>
      Effect.succeed({ useCase: () => Effect.die('unused') })) as unknown as SeedParts['launchBrowser'],
    runCases: ((_useCases: unknown, deps: Parameters<SeedParts['runCases']>[1]) =>
      Effect.sync(() => seen.events.push('run')).pipe(
        Effect.andThen(ran(deps, abort)),
      )) as unknown as SeedParts['runCases'],
    chooser: Effect.sync(() => (seen.chooserOpened++, model)),
    model: () => Effect.succeed(model),
    seedFiles,
    sandboxHere: Effect.void,
    abort,
    workDir: Effect.succeed(join(work, 'logs')),
    ...over,
  }
  return { seen, abort, world, parts }
}

const options = (over: Partial<VerifySeedOptions> = {}): VerifySeedOptions => ({
  sentence: 'an admin with two open orders',
  name: null,
  env: null,
  project: null,
  keep: false,
  ...over,
})

describe('which seed', () => {
  it('chooses one, says why, runs it, and waits for the interrupt before it stops and exits', async () => {
    const t = setup({ fits: true, name: 'two-orders', reason: 'it makes the orders' }, {}, (_d, abort) =>
      Effect.sync(() => {
        setTimeout(() => abort.abort(), 20)
        return summary('passed', null)
      }),
    )
    const code = await Effect.runPromise(verifySeed(options(), t.world, t.parts))
    expect(code).toBe(0)
    expect(t.seen.out).toContain('seed: two-orders — it makes the orders')
    expect(t.seen.asked).toBe(1)
    // The release ran after the run, and before the exit code was handed back.
    expect(t.seen.events).toEqual(['started', 'run', 'stopped'])
    expect(t.seen.out.some((l) => l.startsWith('open: http://127.0.0.1:1'))).toBe(true)
    expect(t.seen.out.at(-1)).toMatch(/^0 model calls|model call/)
    expect(t.seen.out.at(-2)).toBe('stopped')
  })

  it('--name makes no model call, not even to open the chooser', async () => {
    const t = setup(null, {}, (_d, abort) =>
      Effect.sync(() => (setTimeout(() => abort.abort(), 10), summary('passed', null))),
    )
    const code = await Effect.runPromise(verifySeed(options({ name: 'empty-cart' }), t.world, t.parts))
    expect(code).toBe(0)
    expect(t.seen.chooserOpened).toBe(0)
    expect(t.seen.asked).toBe(0)
    expect(t.seen.out).toContain('seed: empty-cart (named)')
  })

  it('none fits starts nothing, prints the reason and the list, and exits 2', async () => {
    const t = setup({ fits: false, name: '', reason: 'nothing makes refunds' })
    const code = await Effect.runPromise(verifySeed(options(), t.world, t.parts))
    expect(code).toBe(2)
    expect(t.seen.started).toBe(0)
    expect(t.seen.err.join('\n')).toContain('no seed fits: nothing makes refunds')
    expect(t.seen.err.join('\n')).toContain('  empty-cart\n    a signed-in user with an empty cart')
    expect(t.seen.err.join('\n')).toContain('refused')
    // The chooser call was paid for, so the spend is printed though nothing was started.
    expect(t.seen.out.at(-1)).toMatch(/^1 seed-model call \$0\.0100/)
  })

  it('the chooser is given the command own signal, and an interrupt during it exits 130 with the spend', async () => {
    const t = setup(null)
    let given: AbortSignal | undefined
    t.parts = {
      ...t.parts,
      chooser: Effect.succeed({
        ask: (q) =>
          Effect.sync(() => {
            given = q.signal
            t.abort.abort()
            return answerOf(null)
          }),
      } satisfies Model),
    }
    expect(await Effect.runPromise(verifySeed(options(), t.world, t.parts))).toBe(130)
    expect(given).toBe(t.abort.signal)
    expect(t.seen.started).toBe(0)
    expect(t.seen.out.at(-1)).toMatch(/model call/)
  })

  it('a name the model made up is a refusal, and starts nothing', async () => {
    const t = setup({ fits: true, name: 'refund-flow', reason: 'guess' })
    const code = await Effect.runPromise(verifySeed(options(), t.world, t.parts))
    expect(code).toBe(2)
    expect(t.seen.started).toBe(0)
    expect(t.seen.err.join('\n')).toContain('"refund-flow", which is not one of the seeds')
  })

  it('--name of an unknown seed names the list; of a refused seed, the refusal', async () => {
    const a = setup(null)
    expect(await Effect.runPromise(verifySeed(options({ name: 'nope' }), a.world, a.parts))).toBe(2)
    expect(a.seen.err.join('\n')).toContain('no seed named nope')
    expect(a.seen.err.join('\n')).toContain('two-orders')
    const b = setup(null)
    expect(await Effect.runPromise(verifySeed(options({ name: 'broken' }), b.world, b.parts))).toBe(2)
    expect(b.seen.err.join('\n')).toContain('the seed broken is refused')
    expect(a.seen.started + b.seen.started).toBe(0)
  })

  it('an unavailable model stops before anything is started', async () => {
    const t = setup(null, {
      chooser: Effect.succeed({ ask: () => Effect.succeed(outage) } satisfies Model),
    })
    const code = await Effect.runPromise(verifySeed(options(), t.world, t.parts))
    expect(code).toBe(2)
    expect(t.seen.started).toBe(0)
    expect(t.seen.err.join('\n')).toContain('the model did not answer')
  })
})

describe('what happens after the seed', () => {
  it('a seed that did not take holds the application, then exits 1', async () => {
    const t = setup({ fits: true, name: 'empty-cart', reason: 'r' }, {}, (_d, abort) =>
      Effect.sync(() => {
        setTimeout(() => {
          t.seen.events.push('held')
          abort.abort()
        }, 20)
        return summary('failed', 'the cart is not empty')
      }),
    )
    const code = await Effect.runPromise(verifySeed(options(), t.world, t.parts))
    expect(code).toBe(1)
    expect(t.seen.events).toEqual(['started', 'run', 'held', 'stopped'])
    expect(t.seen.out.join('\n')).toContain('did not take: the cart is not empty')
  })

  it('hold: false returns right after the verdict, without waiting for an interrupt', async () => {
    const t = setup({ fits: true, name: 'two-orders', reason: 'r' }, {}, () =>
      Effect.succeed(summary('failed', 'no row')),
    )
    // Nothing aborts: a hold would never return.
    const code = await Effect.runPromise(verifySeed(options({ hold: false, name: 'two-orders' }), t.world, t.parts))
    expect(code).toBe(1)
    expect(t.seen.events).toEqual(['started', 'run', 'stopped'])
    expect(t.seen.out.join('\n')).not.toContain('Ctrl+C stops it')
    const took = setup(
      { fits: true, name: 'two-orders', reason: 'r' },
      { workDir: Effect.succeed(join(work, 'again')) },
    )
    expect(
      await Effect.runPromise(verifySeed(options({ hold: false, name: 'two-orders' }), took.world, took.parts)),
    ).toBe(0)
  })

  it('a seed that wrote cookies and did not take still prints how to open a browser with them', async () => {
    const t = setup({ fits: true, name: 'empty-cart', reason: 'r' }, {}, (_d, abort) =>
      Effect.promise(async () => {
        await mkdir(join(work, 'run-dir'), { recursive: true })
        await writeFile(join(work, 'run-dir', 'cookies.txt'), '127.0.0.1\tFALSE\t/\tFALSE\t0\tsid\tabc\n')
        setTimeout(() => abort.abort(), 10)
        return summary('failed', 'taken-if failed')
      }),
    )
    expect(await Effect.runPromise(verifySeed(options(), t.world, t.parts))).toBe(1)
    expect(t.seen.out.join('\n')).toContain('playwright open --load-storage')
  })

  it('the stash writes under the real path of the results directory, not a symlinked one', async () => {
    const link = `${work}-link`
    await symlink(work, link)
    let stashedAt = ''
    const t = setup(
      { fits: true, name: 'empty-cart', reason: 'r' },
      { workDir: Effect.succeed(join(link, 'logs')) },
      (deps, abort) =>
        deps.stash(new Uint8Array([1]), 'png').pipe(
          Effect.orDie,
          Effect.map((r) => {
            stashedAt = r.path
            abort.abort()
            return summary('passed', null)
          }),
        ),
    )
    try {
      await Effect.runPromise(verifySeed(options(), t.world, t.parts))
    } finally {
      await rm(link, { force: true })
    }
    expect(stashedAt.startsWith(`${await realpath(work)}/logs/`)).toBe(true)
  })

  it('a model outage during the seed stops without holding, and exits 2', async () => {
    const t = setup({ fits: true, name: 'empty-cart', reason: 'r' }, {}, (deps) =>
      deps.model
        .ask({ prompt: 'p', schema: {} as never, model: 'seed-model', signal: deps.signal, callId: 'c' })
        .pipe(Effect.as({ end: 'interrupted', results: [] } as RunSummary)),
    )
    t.parts = {
      ...t.parts,
      model: () => Effect.succeed({ ask: () => Effect.succeed(outage) } satisfies Model),
    }
    const code = await Effect.runPromise(verifySeed(options(), t.world, t.parts))
    expect(code).toBe(2)
    expect(t.seen.events).toEqual(['started', 'run', 'stopped'])
    expect(t.seen.err.join('\n')).toContain('the model did not answer')
  })

  it('a proof whose seeds.log could not be written part-way is stopped as any run is: exits 2, with no wrong step said', async () => {
    const withParams = {
      list: () => Effect.succeed(['/repo/seeds/empty-cart']),
      read: () =>
        Effect.succeed(
          '---\nname: empty-cart\ndescription: a cart\nparams:\n  count: 3\nrun: make\ntaken-if: check\n---\nrun it\n',
        ),
    } as unknown as NonNullable<SeedParts['seedFiles']>
    const t = setup({ 'empty-cart': {} }, { seedFiles: withParams })
    let shellCalls = (): number => -1
    t.parts = {
      ...t.parts,
      seedShell: ((ctx: { logDir: string }) => {
        let made = false
        let calls = 0
        shellCalls = () => calls
        // A seed that ignores its params: whatever step 4 changes, it answers taken once it ran.
        return Effect.succeed((c: string, o?: { onOutput?: (chunk: string) => void }) =>
          Effect.sync(() => {
            calls += 1
            // From the second call on, a directory where the file is: every append fails, as a full disk's would.
            if (calls === 2) {
              rmSync(join(ctx.logDir, 'seeds.log'), { force: true })
              mkdirSync(join(ctx.logDir, 'seeds.log'), { recursive: true })
            }
            if (c === 'make') {
              made = true
              const stdout = '{"made":true,"message":"made"}\n'
              o?.onOutput?.(stdout)
              return { exitCode: 0, timedOut: false, stdout }
            }
            // The real shell streams what a command prints as it prints it, which is what appends to seeds.log.
            const stdout = `${JSON.stringify({ taken: made, message: 'checked' })}\n`
            o?.onOutput?.(stdout)
            return { exitCode: 0, timedOut: false, stdout }
          }),
        )
      }) as unknown as NonNullable<SeedParts['seedShell']>,
    }
    const code = await Effect.runPromise(
      verifySeed(options({ name: 'empty-cart', prove: true, hold: false }), t.world, t.parts),
    )
    expect(code).toBe(2)
    expect(t.seen.out.join('\n')).not.toContain('did not take:')
    expect(t.seen.err.join('\n')).toContain('seeds.log could not be written')
    // The stop reached the proof: no command began after the one whose output could not be logged, though the proof had more to run.
    expect(shellCalls()).toBe(2)
  })

  it('a proof whose environment ends part-way is stopped as any run is: exits 2, with no wrong step said', async () => {
    const withParams = {
      list: () => Effect.succeed(['/repo/seeds/empty-cart']),
      read: () =>
        Effect.succeed(
          '---\nname: empty-cart\ndescription: a cart\nparams:\n  count: 3\nrun: make\ntaken-if: check\n---\nrun it\n',
        ),
    } as unknown as NonNullable<SeedParts['seedFiles']>
    const t = setup({ 'empty-cart': {} }, { seedFiles: withParams })
    let onExit: ((f: never) => void) | undefined
    let shellCalls = (): number => -1
    const inner = t.parts.startEnvironment
    t.parts = {
      ...t.parts,
      startEnvironment: ((spec: never, o: { onExit: typeof onExit }) => {
        onExit = o.onExit
        return (inner as unknown as (s: unknown, o: unknown) => Effect.Effect<never, never, never>)(spec, o)
      }) as unknown as SeedParts['startEnvironment'],
      seedShell: (() => {
        let made = false
        let calls = 0
        shellCalls = () => calls
        // A seed that ignores its params: whatever step 4 changes, it answers taken once it ran.
        return Effect.succeed((c: string, o?: { onOutput?: (chunk: string) => void }) =>
          Effect.sync(() => {
            calls += 1
            const stdout =
              c === 'make'
                ? '{"made":true,"message":"made"}\n'
                : `${JSON.stringify({ taken: made, message: 'checked' })}\n`
            if (c === 'make') made = true
            o?.onOutput?.(stdout)
            // The environment ends after the second command has streamed its answer and before its shell returns.
            if (calls === 2)
              onExit?.({ step: 'start', message: 'exited with 1', tail: 'boom', interrupted: false } as never)
            return { exitCode: 0, timedOut: false, stdout }
          }),
        )
      }) as unknown as NonNullable<SeedParts['seedShell']>,
    }
    const code = await Effect.runPromise(
      verifySeed(options({ name: 'empty-cart', prove: true, hold: false }), t.world, t.parts),
    )
    expect(code).toBe(2)
    expect(t.seen.out.join('\n')).not.toContain('did not take:')
    expect(t.seen.err.join('\n')).toContain('environment failure: start — exited with 1')
    // The stop reached the proof: no command began after the one the environment ended during, though the proof had more to run.
    expect(shellCalls()).toBe(2)
  })

  it('a proof whose environment ends while the params call is pending aborts that call and exits 2 at once', async () => {
    const t = setup({ 'empty-cart': {} })
    let onExit: ((f: never) => void) | undefined
    let modelSignal: AbortSignal | undefined
    const inner = t.parts.startEnvironment
    t.parts = {
      ...t.parts,
      startEnvironment: ((spec: never, o: { onExit: typeof onExit }) => {
        onExit = o.onExit
        return (inner as unknown as (s: unknown, o: unknown) => Effect.Effect<never, never, never>)(spec, o)
      }) as unknown as SeedParts['startEnvironment'],
      // A call that answers only when it is aborted: left alone it would run for the model's whole limit.
      model: () =>
        Effect.succeed({
          ask: (q) =>
            Effect.promise(
              () =>
                new Promise<ModelAnswer>((resolve) => {
                  modelSignal = q.signal
                  setTimeout(
                    () =>
                      onExit?.({ step: 'start', message: 'exited with 1', tail: 'boom', interrupted: false } as never),
                    5,
                  )
                  q.signal?.addEventListener('abort', () =>
                    resolve({ answer: null, costUsd: null, failure: 'aborted' }),
                  )
                  setTimeout(() => resolve({ answer: null, costUsd: null, failure: 'ran on' }), 3_000)
                }),
            ),
        } satisfies Model),
    }
    const t0 = Date.now()
    const code = await Effect.runPromise(
      verifySeed(options({ name: 'empty-cart', prove: true, hold: false }), t.world, t.parts),
    )
    expect(Date.now() - t0).toBeLessThan(2_000)
    expect(modelSignal?.aborted).toBe(true)
    expect(code).toBe(2)
    expect(t.seen.err.join('\n')).toContain('environment failure: start — exited with 1')
  })

  it('a seed that was not tried (broken) stops and exits 2 without holding', async () => {
    const t = setup({ fits: true, name: 'empty-cart', reason: 'r' }, {}, () =>
      Effect.succeed(summary('broken', 'the seed shell could not be started')),
    )
    expect(await Effect.runPromise(verifySeed(options(), t.world, t.parts))).toBe(2)
    expect(t.seen.events).toEqual(['started', 'run', 'stopped'])
    expect(t.seen.err.join('\n')).toContain('the seed was not run: the seed shell could not be started')
  })

  it('the application ending during the hold says so, stops, and exits 2', async () => {
    let onExit: ((f: never) => void) | undefined
    const t = setup({ fits: true, name: 'empty-cart', reason: 'r' }, {}, () =>
      Effect.sync(() => {
        setTimeout(
          () => onExit?.({ step: 'start', message: 'exited with 1', tail: 'boom', interrupted: false } as never),
          10,
        )
        return summary('passed', null)
      }),
    )
    const inner = t.parts.startEnvironment
    t.parts = {
      ...t.parts,
      startEnvironment: ((spec: never, o: { onExit: typeof onExit }) => {
        onExit = o.onExit
        return (inner as unknown as (s: unknown, o: unknown) => Effect.Effect<never, never, never>)(spec, o)
      }) as unknown as SeedParts['startEnvironment'],
    }
    expect(await Effect.runPromise(verifySeed(options(), t.world, t.parts))).toBe(2)
    expect(t.seen.err.join('\n')).toContain('environment failure: start — exited with 1')
    expect(t.seen.events.at(-1)).toBe('stopped')
  })

  it('Ctrl+C before the seed finished exits 130', async () => {
    const t = setup({ fits: true, name: 'empty-cart', reason: 'r' }, {}, (_d, abort) =>
      Effect.sync(() => (abort.abort(), { end: 'interrupted', results: [] } as RunSummary)),
    )
    expect(await Effect.runPromise(verifySeed(options(), t.world, t.parts))).toBe(130)
    expect(t.seen.events.at(-1)).toBe('stopped')
  })
})

describe('--env', () => {
  it('is the only environment when absent, and is refused naming them when several', async () => {
    const one = setup({ fits: true, name: 'empty-cart', reason: 'r' }, {}, (_d, abort) =>
      Effect.sync(() => (setTimeout(() => abort.abort(), 10), summary('passed', null))),
    )
    expect(await Effect.runPromise(verifySeed(options(), one.world, one.parts))).toBe(0)

    const many = setup(null, {}, undefined, facts({ web: SPEC, admin: SPEC }))
    expect(await Effect.runPromise(verifySeed(options(), many.world, many.parts))).toBe(2)
    expect(many.seen.err.join('\n')).toContain('more than one environment')
    expect(many.seen.err.join('\n')).toContain('web, admin')
    expect(many.seen.started).toBe(0)

    const unknown = setup(null)
    expect(await Effect.runPromise(verifySeed(options({ env: 'nope' }), unknown.world, unknown.parts))).toBe(2)
    expect(unknown.seen.err.join('\n')).toContain('no environment named nope')
    expect(unknown.seen.err.join('\n')).toContain('it names web')
  })

  it('chooseEnvironment says what the recipe names', () => {
    expect(chooseEnvironment(['web'], 'o/r', null)).toEqual({ name: 'web' })
    expect(chooseEnvironment(['web', 'api'], 'o/r', 'api')).toEqual({ name: 'api' })
    expect(chooseEnvironment([], 'o/r', null)).toContain('no environment')
    expect(chooseEnvironment([], 'o/r', 'x')).toContain('it names none')
  })
})

describe('the pure parts', () => {
  const seed = (name: string, description: string, params: Record<string, string> = {}): SeedEntry =>
    ({
      name,
      description,
      params,
      optional: [],
      oneOf: [],
      needs: [],
      repeats: null,
      body: '',
      dir: `/s/${name}`,
      run: 'make',
      takenIf: 'check',
      takenWhen: null,
    }) as SeedEntry

  it('the chooser prompt lists every seed with its description and params, and the sentence', () => {
    const p = chooserPrompt('an admin', [
      seed('a', 'makes an admin', { role: 'which role' }),
      seed('b', 'makes a guest'),
    ])
    expect(p).toContain('- a: makes an admin')
    expect(p).toContain('- role: which role')
    expect(p).toContain('- b: makes a guest')
    expect(p).toContain('The state wanted: an admin')
  })

  it('tailOf is the last lines', () => {
    expect(tailOf('')).toEqual([])
    expect(tailOf('a\nb\nc\n', 2)).toEqual(['b', 'c'])
  })

  it('a cookie jar becomes a storage state, and a bad one is nothing', () => {
    const jar = '127.0.0.1\tFALSE\t/\tFALSE\t0\tsid\tabc\n'
    const state = JSON.parse(storageStateOf(jar) ?? 'null') as { cookies: Array<{ name: string; sameSite: string }> }
    expect(state.cookies[0]).toMatchObject({ name: 'sid', sameSite: 'Lax' })
    expect(storageStateOf('not a jar')).toBeNull()
  })
})

const helpOf = async (...args: string[]): Promise<string> => {
  let text = ''
  vi.spyOn(process.stdout, 'write').mockImplementation((t: string | Uint8Array) => ((text += String(t)), true))
  vi.spyOn(process.stderr, 'write').mockImplementation((t: string | Uint8Array) => ((text += String(t)), true))
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void (text += `${a.join(' ')}\n`))
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void (text += `${a.join(' ')}\n`))
  await runCli(['node', 'lingtai', ...args], {})
  return text
}

const subcommandsOf = (help: string): string[] =>
  (help.split('SUBCOMMANDS\n')[1] ?? '')
    .split('\n')
    .map((l) => l.trim().split(/\s+/)[0] ?? '')
    .filter((w) => w !== '')

describe('the help of verify and of seed', () => {
  it('lingtai verify --help lists install, init and run, and no seed', async () => {
    expect(subcommandsOf(await helpOf('verify', '--help')).sort()).toEqual(['init', 'install', 'run'])
  })

  it('lingtai seed --help lists run, write, merge, drop, list and show', async () => {
    expect(subcommandsOf(await helpOf('seed', '--help')).sort()).toEqual([
      'drop',
      'list',
      'merge',
      'run',
      'show',
      'write',
    ])
  })
})

describe('seed list', () => {
  const files = (all: Record<string, string>): NonNullable<SeedParts['seedFiles']> =>
    ({
      list: () => Effect.succeed(Object.keys(all).map((f) => f.replace(/\/SEED\.md$/, ''))),
      read: (file: string) => Effect.succeed(all[file] ?? null),
    }) as unknown as NonNullable<SeedParts['seedFiles']>

  const listed = async (
    over: Partial<Pick<SeedParts, 'recipe' | 'seedFiles'>> = {},
    json = false,
  ): Promise<{ code: number; out: string[]; err: string[] }> => {
    const out: string[] = []
    const err: string[] = []
    const world = { log: (l: string) => void out.push(l), err: (l: string) => void err.push(l) }
    const parts = { recipe: () => Effect.succeed(facts()), seedFiles, ...over }
    const code = await Effect.runPromise(seedListing({ project: null, json }, world, parts))
    return { code, out, err }
  }

  it('prints each seed with its params under it, and each refused directory with its reason, and exits 0', async () => {
    const all = {
      '/repo/seeds/empty-cart/SEED.md': seedMd('empty-cart', 'an empty cart'),
      '/repo/seeds/two-orders/SEED.md':
        '---\nname: two-orders\ndescription: two open orders\nparams:\n  count: how many orders\n  who: the admin\nrun: make\ntaken-if: check\n---\nrun it\n',
      '/repo/seeds/broken/SEED.md': 'no frontmatter here',
    }
    const r = await listed({ seedFiles: files(all) })
    expect(r.code).toBe(0)
    expect(r.err).toEqual([])
    expect(r.out.slice(0, 9)).toEqual([
      'seeds',
      '  empty-cart',
      '    an empty cart',
      '',
      '  two-orders',
      '    two open orders',
      '    count  how many orders',
      '    who    the admin',
      '',
    ])
    expect(r.out[9]).toMatch(/^ {2}✗ .*broken$/)
    expect(r.out[10]).toMatch(/^ {4}refused {2}.+/)
    expect(r.out).toHaveLength(11)
  })

  it('names the needs of a seed first among its facts, and leaves the line out when there are none', async () => {
    const all = {
      '/repo/seeds/project/SEED.md': seedMd('project', 'a project'),
      '/repo/seeds/chain/SEED.md':
        '---\nname: chain\ndescription: a chain\nneeds: [project]\nparams:\n  n: how many\nrun: make\ntaken-if: check\n---\nx\n',
    }
    const r = await listed({ seedFiles: files(all) })
    expect(r.out).toEqual([
      'seeds',
      '  chain',
      '    a chain',
      '    needs  project',
      '    n      how many',
      '',
      '  project',
      '    a project',
    ])
  })

  it('has no hand-placed alignment across seeds: a long param name moves only its own seed', async () => {
    const all = {
      '/repo/seeds/a/SEED.md':
        '---\nname: a\ndescription: da\nparams:\n  a-very-long-param-name: x\nrun: make\ntaken-if: check\n---\nx\n',
      '/repo/seeds/b/SEED.md': '---\nname: b\ndescription: db\nparams:\n  p: y\nrun: make\ntaken-if: check\n---\nx\n',
    }
    const r = await listed({ seedFiles: files(all) })
    expect(r.out).toContain('    p  y')
  })

  it('with only refused directories, prints the heading and the refused things', async () => {
    const r = await listed({ seedFiles: files({ '/repo/seeds/broken/SEED.md': 'no frontmatter here' }) })
    expect(r.code).toBe(0)
    expect(r.out[0]).toBe('seeds')
    expect(r.out[1]).toMatch(/^ {2}✗ .*broken$/)
  })

  it('--json is one document with the seeds and the refused directories', async () => {
    const all = {
      '/repo/seeds/two-orders/SEED.md':
        '---\nname: two-orders\ndescription: two open orders\nparams:\n  count: how many orders\nrun: make --count "$count"\ntaken-if: "true"\n---\nrun it\n',
      '/repo/seeds/broken/SEED.md': 'no frontmatter here',
    }
    const r = await listed({ seedFiles: files(all) }, true)
    expect(r.code).toBe(0)
    expect(r.err).toEqual([])
    expect(r.out).toHaveLength(1)
    const doc = JSON.parse(r.out[0]!)
    expect(doc.command).toBe('seed list')
    expect(doc.seeds).toEqual([
      {
        name: 'two-orders',
        description: 'two open orders',
        dir: expect.stringMatching(/two-orders$/),
        needs: [],
        params: { count: 'how many orders' },
        optional: [],
        oneOf: [],
        run: 'make --count "$count"',
        takenIf: 'true',
        takenWhen: null,
      },
    ])
    expect(doc.refused).toEqual([{ dir: expect.stringMatching(/broken$/), reason: expect.any(String) }])
  })

  it('--json with no seeds is an empty array', async () => {
    const r = await listed({ seedFiles: files({}) }, true)
    expect(JSON.parse(r.out[0]!)).toMatchObject({ command: 'seed list', seeds: [], refused: [] })
  })

  it('--json on an unreadable recipe is the error document on stdout, exit 2, nothing on stderr', async () => {
    const r = await listed({ recipe: () => Effect.succeed('cannot read the recipe') }, true)
    expect(r.code).toBe(2)
    expect(r.err).toEqual([])
    expect(JSON.parse(r.out[0]!)).toMatchObject({
      command: 'seed list',
      error: { code: 'recipe', message: 'cannot read the recipe' },
    })
  })

  it('says `no seeds` for an empty root, and still exits 0', async () => {
    const r = await listed({ seedFiles: files({}) })
    expect(r.code).toBe(0)
    expect(r.out).toEqual(['no seeds'])
  })

  it('a directory that cannot be listed is exit 2 with the reason, never `no seeds`', async () => {
    const failing = {
      list: () => Effect.fail(new Error('EACCES: permission denied')),
      read: () => Effect.succeed(null),
    } as unknown as NonNullable<SeedParts['seedFiles']>
    const r = await listed({ seedFiles: failing })
    expect(r.code).toBe(2)
    expect(r.out).toEqual([])
    expect(r.err.join('\n')).toContain('the seeds under seeds could not be read')
    expect(r.err.join('\n')).toContain('EACCES')
  })

  it('a recipe that cannot be read is exit 2 with its refusal', async () => {
    const r = await listed({ recipe: () => Effect.succeed('cannot read the recipe: not a git repository') })
    expect(r.code).toBe(2)
    expect(r.out).toEqual([])
    expect(r.err).toEqual(['cannot read the recipe: not a git repository'])
  })

  it('lists the seeds of a recipe with no environment, and of one with two: it never asks which', async () => {
    for (const environments of [{}, { web: SPEC, admin: SPEC }]) {
      const r = await listed({ recipe: () => Effect.succeed(facts(environments)) })
      expect(r.code).toBe(0)
      expect(r.out).toContain('    a signed-in admin with two open orders')
    }
  })
})

describe('seed show', () => {
  const all: Record<string, string> = {
    '/repo/e2e/seeds/with-params/SEED.md':
      '---\nname: with-params\ndescription: two open orders\nparams:\n  count: how many orders\n  who: the admin\nrun: node make.ts\ntaken-if: node taken.ts\n---\nrun make.ts\n',
    '/repo/e2e/seeds/no-params/SEED.md':
      '---\nname: no-params\ndescription: an empty cart\nrun: make\ntaken-if: check\ntaken-when: the cart page says empty\n---\nrun it\n',
    '/repo/e2e/seeds/plain/SEED.md': seedMd('plain', 'plain'),
    '/repo/e2e/seeds/project/SEED.md': seedMd('project', 'a project'),
    '/repo/e2e/seeds/ticket/SEED.md': seedMd('ticket', 'a ticket'),
    '/repo/e2e/seeds/with-needs/SEED.md':
      '---\nname: with-needs\ndescription: a chain\nneeds: [project, ticket]\nrun: make\ntaken-if: check\n---\nrun it\n',
    '/repo/e2e/seeds/broken/SEED.md': 'no frontmatter here',
  }
  const files = {
    list: () => Effect.succeed(Object.keys(all).map((f) => f.replace(/\/SEED\.md$/, ''))),
    read: (file: string) => Effect.succeed(all[file] ?? null),
  } as unknown as NonNullable<SeedParts['seedFiles']>

  const shown = async (name: string, over: Partial<Pick<SeedParts, 'recipe'>> = {}, json = false) => {
    const out: string[] = []
    const err: string[] = []
    const world = { log: (l: string) => void out.push(l), err: (l: string) => void err.push(l) }
    const parts = { recipe: () => Effect.succeed({ ...facts(), seeds: 'e2e/seeds' }), seedFiles: files, ...over }
    const code = await Effect.runPromise(seedShow({ project: null, name, json }, world, parts))
    return { code, out, err }
  }

  it('prints a seed with params: name, dir, description, params, taken-if and the body as read', async () => {
    const r = await shown('with-params')
    expect(r.code).toBe(0)
    expect(r.err).toEqual([])
    expect(r.out).toEqual([
      'with-params',
      '  two open orders',
      '  dir       e2e/seeds/with-params',
      '  needs     none',
      '  count     how many orders',
      '  who       the admin',
      '  run       node make.ts',
      '  taken-if  node taken.ts',
      '',
      'SEED.md',
      'run make.ts',
    ])
  })

  it('prints the needs of a seed that has them', async () => {
    const r = await shown('with-needs')
    expect(r.code).toBe(0)
    expect(r.out.slice(0, 4)).toEqual([
      'with-needs',
      '  a chain',
      '  dir       e2e/seeds/with-needs',
      '  needs     project, ticket',
    ])
  })

  it('prints `params: none` and a taken-when', async () => {
    const r = await shown('no-params')
    expect(r.code).toBe(0)
    expect(r.out.slice(0, 8)).toEqual([
      'no-params',
      '  an empty cart',
      '  dir         e2e/seeds/no-params',
      '  needs       none',
      '  params      none',
      '  run         make',
      '  taken-if    check',
      '  taken-when  the cart page says empty',
    ])
  })

  it('prints run and taken-if, and no taken-when line when there is none', async () => {
    const r = await shown('plain')
    expect(r.out).toContain('  run       make')
    expect(r.out).toContain('  taken-if  check')
    expect(r.out.some((l) => l.includes('taken-when'))).toBe(false)
  })

  it('an unknown name is answered as `seed run --name` does, the list after it, exit 2', async () => {
    const r = await shown('lib')
    expect(r.code).toBe(2)
    expect(r.out).toEqual([])
    expect(r.err[0]).toBe('no seed named lib under e2e/seeds')
    expect(r.err).toContain('  with-params')
    expect(r.err).toContain('    two open orders')
  })

  it('a refused name says it is refused and why, never unknown, exit 2', async () => {
    const r = await shown('broken')
    expect(r.code).toBe(2)
    expect(r.err[0]).toMatch(/^the seed broken is refused: /)
    expect(r.err.some((l) => /^ {2}✗ .*broken$/.test(l))).toBe(true)
  })

  it('--json is the seed with its body, params as an object and run, takenIf and takenWhen as values', async () => {
    const r = await shown('plain', {}, true)
    expect(r.code).toBe(0)
    const doc = JSON.parse(r.out[0]!)
    expect(doc.command).toBe('seed show')
    expect(doc.seed).toMatchObject({
      name: 'plain',
      dir: 'e2e/seeds/plain',
      needs: [],
      params: {},
      run: 'make',
      takenIf: 'check',
      takenWhen: null,
    })
    expect(typeof doc.seed.body).toBe('string')
  })

  it('--json on an unknown name is the error document, exit 2, nothing on stderr', async () => {
    const r = await shown('lib', {}, true)
    expect(r.code).toBe(2)
    expect(r.err).toEqual([])
    expect(JSON.parse(r.out[0]!)).toMatchObject({
      command: 'seed show',
      error: { code: 'unknown-seed', message: 'no seed named lib under e2e/seeds' },
    })
  })

  it('--json on a refused name says refused-seed', async () => {
    const r = await shown('broken', {}, true)
    expect(JSON.parse(r.out[0]!).error.code).toBe('refused-seed')
  })

  it('--json on an unreadable recipe is the recipe error document', async () => {
    const r = await shown('x', { recipe: () => Effect.succeed('cannot read the recipe') }, true)
    expect(r.code).toBe(2)
    expect(JSON.parse(r.out[0]!).error.code).toBe('recipe')
  })

  it('a recipe that cannot be read is the refusal of seed list, exit 2', async () => {
    const r = await shown('x', { recipe: () => Effect.succeed('cannot read the recipe: not a git repository') })
    expect(r.code).toBe(2)
    expect(r.err).toEqual(['cannot read the recipe: not a git repository'])
  })
})
