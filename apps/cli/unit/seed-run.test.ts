/**
 * `seed run` in a worktree of its own (#1808) over a fake session and fake `SeedParts`: nothing here reaches git, pnpm
 * or the machine's checkout.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Model } from '@lingtai/verify'
import { Effect } from 'effect'
import { afterAll, describe, expect, it } from 'vitest'

import type { GitAnswer, SeedFacts, SeedSession } from '../src/seed-branch.ts'
import { seedListAt, seedRun, seedShowAt } from '../src/seed-run.ts'
import type { SeedParts, VerifySeedOptions } from '../src/verify-seed.ts'

const logs = mkdtempSync(join(tmpdir(), 'seed-run-'))
afterAll(() => rmSync(logs, { recursive: true, force: true }))
let logN = 0

const facts: SeedFacts = {
  project: 'shop',
  seeds: 'seeds',
  target: 'studio',
  limits: { wallMs: 1_000_000 },
  runtime: 'claude-code',
  worktreeOf: (id) => `/wt/${id}`,
  worktreesDir: '/wt',
}

const ok = (stdout = ''): GitAnswer => ({ code: 0, stdout, stderr: '' })

const seedMd = '---\nname: a\ndescription: a seed\nrun: make\ntaken-if: check\n---\nrun it\n'

const rig = (
  over: {
    list?: string[]
    fetchFails?: boolean
    hangAdd?: boolean
    prepare?: 'ok' | 'fail' | 'aborted' | 'none' | 'chatty'
    held?: string[]
  } = {},
) => {
  const events: string[] = []
  const gits: string[][] = []
  const out: string[] = []
  const err: string[] = []
  const abort = new AbortController()
  let opened = 0
  const session: SeedSession = {
    facts,
    skill: Effect.succeed(''),
    fetch: over.fetchFails === true ? Effect.fail(new Error('network down')) : Effect.void,
    git: (args) =>
      over.hangAdd === true && args[0] === 'worktree' && args[1] === 'add'
        ? Effect.sync(() => void gits.push(args)).pipe(Effect.flatMap(() => Effect.never))
        : Effect.sync(() => {
            gits.push(args)
            if (args[0] === 'rev-parse') return ok('abcdef1234567890\n')
            return ok()
          }),
    checkedOut: () => Effect.succeed(null),
    readText: () => Effect.succeed(null),
    list: () => Effect.succeed(over.list ?? []),
    remove: (path) => Effect.sync(() => void events.push(`remove ${path}`)),
    claim: (id) =>
      Effect.gen(function* () {
        if (over.held?.includes(id) === true) return { ok: false, holder: null } as const
        events.push(`claim ${id}`)
        yield* Effect.addFinalizer(() => Effect.sync(() => void events.push(`release ${id}`)))
        return { ok: true } as const
      }),
    readSeeds: () => Effect.succeed({ names: [], refused: [] }),
    agent: () => Effect.die('unused'),
    verify: () => Effect.die('unused'),
    now: () => 0,
    stamp: () => 's1',
    abort,
    ...(over.prepare === 'none'
      ? {}
      : {
          prepare: (_root, _signal, log, say) =>
            Effect.sync(() => {
              events.push('prepare')
              if (over.prepare === 'chatty') {
                for (const l of ['$ pip install', 'collecting django', 'pip done in 1.0s']) log(l)
                for (const l of ['$ pip install', 'pip done in 1.0s']) say?.(l)
              }
              if (over.prepare === 'aborted') abort.abort()
            }).pipe(
              Effect.flatMap(() =>
                over.prepare === 'fail' || over.prepare === 'aborted'
                  ? Effect.fail({
                      _tag: 'EnvironmentFailed',
                      step: 'install',
                      message: 'boom',
                      tail: '',
                      interrupted: over.prepare === 'aborted',
                    } as never)
                  : Effect.void,
              ),
            ),
        }),
  }
  const branch = {
    open: () => Effect.sync(() => ((opened += 1), session)),
  }
  const started: { cwd: string; root: string }[] = []
  const model: Model = {
    ask: () =>
      Effect.sync(() => {
        events.push('choose')
        return { answer: { fits: true, name: 'a', reason: 'r' }, costUsd: 0.01, failure: null }
      }),
  }
  const parts = (exit: 'ok' | 'none-fits' | 'interrupt'): SeedParts => ({
    recipe: () => Effect.die('replaced'),
    startEnvironment: ((_spec: unknown, o: { cwd: string; root: string }) =>
      Effect.sync(() => {
        events.push('start')
        started.push({ cwd: o.cwd, root: o.root })
        return { base: 'http://x', dir: '/d', ports: {}, processEnv: {}, cwd: o.cwd }
      })) as unknown as SeedParts['startEnvironment'],
    launchBrowser: (() =>
      Effect.succeed({ useCase: () => Effect.die('unused') })) as unknown as SeedParts['launchBrowser'],
    runCases: (() =>
      Effect.sync(() => {
        if (exit === 'interrupt') abort.abort()
        else setTimeout(() => abort.abort(), 5)
        return {
          end: 'finished',
          results: [{ name: 'x', line: 0, status: 'passed', message: null, steps: [], trace: null, start: 0, stop: 1 }],
        }
      })) as unknown as SeedParts['runCases'],
    chooser: Effect.succeed(
      exit === 'none-fits'
        ? {
            ask: () => Effect.succeed({ answer: { fits: false, name: '', reason: 'none' }, costUsd: 0, failure: null }),
          }
        : model,
    ),
    model: () => Effect.succeed(model),
    seedFiles: {
      list: (dir: string) => Effect.succeed([`${dir}/a`]),
      read: () => Effect.succeed(seedMd),
    } as unknown as SeedParts['seedFiles'],
    sandboxHere: Effect.void,
    workDir: Effect.sync(() => join(logs, `l${(logN += 1)}`)),
  })
  const recipeAt = (_p: string | null, root: string) =>
    Effect.succeed({
      project: 'o/r',
      root,
      environments: { web: { workdir: 'apps/board', start: 'serve', ready: 'http://x', timeout: '1s' } } as never,
      seeds: 'seeds',
      seedModel: 'm',
    })
  const world = { log: (l: string) => void out.push(l), err: (l: string) => void err.push(l) }
  return { abort, events, gits, out, err, started, branch, parts, recipeAt, world, opened: () => opened }
}

const options = (over: Partial<VerifySeedOptions> = {}): VerifySeedOptions => ({
  sentence: 'a thing',
  name: null,
  env: null,
  project: null,
  keep: false,
  ...over,
})

const run = (r: ReturnType<typeof rig>, o: VerifySeedOptions, exit: 'ok' | 'none-fits' | 'interrupt' = 'ok') =>
  Effect.runPromise(seedRun(o, r.world, r.branch, r.parts(exit), r.recipeAt))

describe('seed run in a worktree of its own', () => {
  it('cuts the worktree from the target, starts the environment in it, prepares after the choice, and removes it', async () => {
    const r = rig()
    expect(await run(r, options())).toBe(0)
    expect(r.gits).toContainEqual(['worktree', 'add', '--force', '--detach', '/wt/seed-run.s1', 'abcdef1234567890'])
    expect(r.started).toEqual([{ cwd: '/wt/seed-run.s1/apps/board', root: '/wt/seed-run.s1' }])
    expect(r.events.indexOf('choose')).toBeLessThan(r.events.indexOf('prepare'))
    expect(r.events.indexOf('prepare')).toBeLessThan(r.events.indexOf('start'))
    expect(r.gits).toContainEqual(['worktree', 'prune'])
    // Removed before its claim is released.
    expect(r.events.indexOf('remove /wt/seed-run.s1')).toBeLessThan(r.events.indexOf('release seed-run.s1'))
    expect(r.out).toContain('worktree: /wt/seed-run.s1')
    expect(r.out).toContain('cut from studio at abcdef123456')
  })

  it('prints the install command and its duration, and keeps the install output in environment.log only', async () => {
    const r = rig({ prepare: 'chatty' })
    expect(await run(r, options())).toBe(0)
    const said = r.err.join('\n')
    expect(said).toContain('$ pip install')
    expect(said).toContain('pip done in 1.0s')
    expect(said).not.toContain('collecting django')
    expect(r.out.join('\n')).not.toContain('collecting django')
    const file = readFileSync(join(logs, `l${logN}`, 'environment.log'), 'utf8')
    expect(file).toContain('collecting django')
    expect(file).toContain('$ pip install')
  })

  it('removes it after a refusal, and prepares nothing when no seed fits', async () => {
    const r = rig()
    expect(await run(r, options(), 'none-fits')).toBe(2)
    expect(r.events).not.toContain('prepare')
    expect(r.events).not.toContain('start')
    expect(r.events).toContain('remove /wt/seed-run.s1')
  })

  it('removes it after Ctrl+C', async () => {
    const r = rig()
    expect(await run(r, options(), 'interrupt')).toBe(130)
    expect(r.events).toContain('remove /wt/seed-run.s1')
  })

  it('an install that fails is an environment failure naming the install, and the worktree is removed', async () => {
    const r = rig({ prepare: 'fail' })
    expect(await run(r, options())).toBe(2)
    expect(r.err.join('\n')).toContain('environment failure')
    expect(r.err.join('\n')).toContain('install — boom')
    expect(r.events).not.toContain('start')
    expect(r.events).toContain('remove /wt/seed-run.s1')
  })

  it('Ctrl+C during the preparation starts nothing, exits 130 and removes the worktree', async () => {
    const r = rig({ prepare: 'aborted' })
    expect(await run(r, options())).toBe(130)
    expect(r.events).not.toContain('start')
    expect(r.events).toContain('remove /wt/seed-run.s1')
  })

  it('--keep with an install that fails removes the worktree and does not say it kept one', async () => {
    const r = rig({ prepare: 'fail' })
    expect(await run(r, options({ keep: true }))).toBe(2)
    expect(r.events).toContain('remove /wt/seed-run-kept.s1')
    expect(r.out.join('\n')).not.toContain('kept worktree')
    expect(r.events).not.toContain('start')
  })

  it('Ctrl+C while the worktree is being cut removes it, whatever --keep says', async () => {
    for (const keep of [false, true]) {
      const r = rig({ hangAdd: true })
      setTimeout(() => r.abort.abort(), 20)
      const code = await Effect.runPromise(
        seedRun(options({ keep }), r.world, r.branch, { ...r.parts('ok'), abort: r.abort }, r.recipeAt),
      )
      expect(code).toBe(130)
      expect(r.started).toEqual([])
      expect(r.events).toContain(`remove /wt/${keep ? 'seed-run-kept' : 'seed-run'}.s1`)
      expect(r.events.indexOf('remove /wt/seed-run' + (keep ? '-kept' : '') + '.s1')).toBeLessThan(
        r.events.indexOf('release seed-run' + (keep ? '-kept' : '') + '.s1'),
      )
    }
  })

  it('a fetch that fails starts nothing and says so', async () => {
    const r = rig({ fetchFails: true })
    expect(await run(r, options())).toBe(2)
    expect(r.err.join('\n')).toContain('✗ the seed worktree could not be made: ')
    expect(r.started).toEqual([])
  })

  it('--keep takes a namespace nothing sweeps, leaves the worktree and says where it is', async () => {
    const r = rig()
    expect(await run(r, options({ keep: true }))).toBe(0)
    expect(r.gits).toContainEqual([
      'worktree',
      'add',
      '--force',
      '--detach',
      '/wt/seed-run-kept.s1',
      'abcdef1234567890',
    ])
    expect(r.events.some((e) => e.startsWith('remove '))).toBe(false)
    expect(r.out.join('\n')).toContain('kept worktree: /wt/seed-run-kept.s1')
  })

  it('--keep that refuses before the start still removes the worktree', async () => {
    const r = rig()
    expect(await run(r, options({ keep: true }), 'none-fits')).toBe(2)
    expect(r.events).toContain('remove /wt/seed-run-kept.s1')
  })

  it('sweeps an unclaimed seed-run worktree and leaves a kept one alone', async () => {
    const r = rig({ list: ['seed-run.old', 'seed-run-kept.mine'] })
    await run(r, options())
    expect(r.events).toContain('remove /wt/seed-run.old')
    expect(r.events).not.toContain('remove /wt/seed-run-kept.mine')
  })
})

describe('--here', () => {
  it('opens no session and passes no root', async () => {
    const r = rig()
    const parts = r.parts('ok')
    let seenRoot: string | undefined
    const code = await Effect.runPromise(
      seedRun(options({ here: true }), r.world, r.branch, {
        ...parts,
        abort: r.abort,
        recipe: () =>
          Effect.succeed({
            project: 'o/r',
            root: '/here',
            environments: { web: { workdir: '.', start: 's', ready: 'http://x', timeout: '1s' } } as never,
            seeds: 'seeds',
            seedModel: 'm',
          }),
        startEnvironment: ((spec: unknown, o: { root: string }) => {
          seenRoot = o.root
          return (parts.startEnvironment as (...a: unknown[]) => unknown)(spec, o)
        }) as unknown as SeedParts['startEnvironment'],
      }),
    )
    expect(code).toBe(0)
    expect(r.opened()).toBe(0)
    expect(seenRoot).toBe('/here')
    expect(r.out.some((l) => l.includes('(--here)'))).toBe(true)
  })

  it('names the root the seeds are read from, not the process directory', async () => {
    const r = rig()
    const parts = r.parts('ok')
    await Effect.runPromise(
      seedRun(options({ here: true }), r.world, r.branch, {
        ...parts,
        abort: r.abort,
        recipe: () =>
          Effect.succeed({
            project: 'o/r',
            root: '/caller-checkout',
            environments: { web: { workdir: '.', start: 's', ready: 'http://x', timeout: '1s' } } as never,
            seeds: 'seeds',
            seedModel: 'm',
          }),
      }),
    )
    expect(r.out).toContain('checkout: /caller-checkout (--here)')
    expect(r.out.some((l) => l.includes(process.cwd()))).toBe(false)
  })

  it('prints no checkout line when the recipe does not resolve', async () => {
    const r = rig()
    const parts = r.parts('ok')
    await Effect.runPromise(
      seedRun(options({ here: true }), r.world, r.branch, {
        ...parts,
        abort: r.abort,
        recipe: () => Effect.succeed('not a checkout' as never),
      }),
    )
    expect(r.out.some((l) => l.startsWith('checkout:'))).toBe(false)
  })
})

describe('seed list and seed show read the landing branch (#1818)', () => {
  const listed = (r: ReturnType<typeof rig>, json: boolean) =>
    Effect.runPromise(seedListAt({ project: null, json }, r.world, r.branch, r.parts('ok'), r.recipeAt))

  it('without --here reads the worktree cut from the target, and removes it', async () => {
    const r = rig()
    const roots: string[] = []
    const code = await Effect.runPromise(
      seedListAt({ project: null }, r.world, r.branch, r.parts('ok'), (p, root) => {
        roots.push(root)
        return r.recipeAt(p, root)
      }),
    )
    expect(code).toBe(0)
    expect(roots).toEqual(['/wt/seed-run.s1'])
    expect(r.gits).toContainEqual(['worktree', 'add', '--force', '--detach', '/wt/seed-run.s1', 'abcdef1234567890'])
    expect(r.out.join('\n')).toContain('a seed')
    expect(r.err.join('\n')).toContain('studio at abcdef123456, as pushed')
    expect(r.events).toContain('remove /wt/seed-run.s1')
    expect(r.events).not.toContain('prepare')
  })

  it('under --json stdout is the one document and stderr is empty', async () => {
    const r = rig()
    expect(await listed(r, true)).toBe(0)
    expect(r.out).toHaveLength(1)
    expect(JSON.parse(r.out[0]!)).toMatchObject({ command: 'seed list' })
    expect(r.err).toEqual([])
    expect(r.events).toContain('remove /wt/seed-run.s1')
  })

  it('a cut that fails is an error document with seeds-unreadable under --json, nothing on stderr', async () => {
    const r = rig({ fetchFails: true })
    expect(await listed(r, true)).toBe(2)
    expect(r.out).toHaveLength(1)
    expect(JSON.parse(r.out[0]!)).toMatchObject({ command: 'seed list' })
    expect(r.out[0]).toContain('seeds-unreadable')
    expect(r.out[0]).toContain('network down')
    expect(r.err).toEqual([])
  })

  it('a cut that fails is said on stderr without --json, and exits 2', async () => {
    const r = rig({ fetchFails: true })
    expect(await listed(r, false)).toBe(2)
    expect(r.out).toEqual([])
    expect(r.err.join('\n')).toContain('network down')
  })

  it('seed show reads the cut worktree too', async () => {
    const r = rig()
    const roots: string[] = []
    const code = await Effect.runPromise(
      seedShowAt({ project: null, name: 'a', json: true }, r.world, r.branch, r.parts('ok'), (p, root) => {
        roots.push(root)
        return r.recipeAt(p, root)
      }),
    )
    expect(code).toBe(0)
    expect(roots).toEqual(['/wt/seed-run.s1'])
    expect(r.out).toHaveLength(1)
    expect(r.err).toEqual([])
  })
})
