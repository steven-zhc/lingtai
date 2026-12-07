/**
 * `lingtai verify seed` (#1704) over a fake recipe, environment, browser, runner and model: what it chooses, what it
 * starts, when it holds, and that the environment is released before the exit code is handed back.
 */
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
  tailOf,
  verifySeed,
} from '../src/verify-seed.ts'
import { runCli } from '../test/cli.ts'

const SPEC = { workdir: '.', start: 'serve', ready: 'http://127.0.0.1:1/', timeout: '1s' } as never

const seedMd = (name: string, description: string): string =>
  `---\nname: ${name}\ndescription: ${description}\n---\nrun it\n`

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
  ran: (deps: Parameters<SeedParts['runScript']>[1], abort: AbortController) => Effect.Effect<RunSummary> = () =>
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
    runScript: ((_useCases: unknown, deps: Parameters<SeedParts['runScript']>[1]) =>
      Effect.sync(() => seen.events.push('run')).pipe(
        Effect.andThen(ran(deps, abort)),
      )) as unknown as SeedParts['runScript'],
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
    expect(t.seen.err.join('\n')).toContain('empty-cart — a signed-in user with an empty cart')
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
    ({ name, description, params, body: '', dir: `/s/${name}`, taken: null }) as SeedEntry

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

describe('lingtai verify --help', () => {
  it('lists seed', async () => {
    let out = ''
    let err = ''
    vi.spyOn(process.stdout, 'write').mockImplementation((t: string | Uint8Array) => ((out += String(t)), true))
    vi.spyOn(process.stderr, 'write').mockImplementation((t: string | Uint8Array) => ((err += String(t)), true))
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void (out += `${a.join(' ')}\n`))
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void (err += `${a.join(' ')}\n`))
    await runCli(['node', 'lingtai', 'verify', '--help'], {})
    expect(`${out}${err}`).toContain('seed')
  })
})
