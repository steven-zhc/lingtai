/**
 * `verify run --env` in a worktree of its own (#1829) over a fake session and fake parts: nothing here reaches git, pnpm,
 * a browser or the machine's checkout. The run itself stops at the browser, which is not installed here; what is claimed
 * is the order of the cut, the removal and the refusals before it.
 */
import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'

import type { GitAnswer, SeedFacts, SeedSession } from '../src/seed-branch.ts'
import { type VerifyRunParts, verifyRunInWorktree } from '../src/verify-run.ts'
import type { EnvironmentPort, VerifyOptions } from '../src/verify.ts'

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

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
const listening = (): number[] => SIGNALS.map((s) => process.listenerCount(s))

const rig = (
  over: { exists?: boolean; root?: string; hangAdd?: boolean; prepare?: 'ok' | 'fail'; live?: boolean } = {},
) => {
  // What the process listens to at the instant of the cut and of the claim: the signals must be taken before either.
  const atCut: number[][] = []
  const atClaim: number[][] = []
  const events: string[] = []
  const gits: string[][] = []
  const out: string[] = []
  const abort = new AbortController()
  const session: SeedSession = {
    facts,
    skill: Effect.succeed(''),
    fetch: Effect.void,
    git: (args) =>
      over.hangAdd === true && args[0] === 'worktree' && args[1] === 'add'
        ? Effect.sync(() => void (events.push('cut'), atCut.push(listening()))).pipe(Effect.flatMap(() => Effect.never))
        : Effect.sync(() => {
            gits.push(args)
            if (args[0] === 'worktree' && args[1] === 'add') {
              events.push('cut')
              atCut.push(listening())
            }
            if (args[0] === 'rev-parse') return ok('abcdef1234567890\n')
            return ok()
          }),
    checkedOut: () => Effect.succeed(null),
    readText: () => Effect.succeed(null),
    list: () => Effect.succeed([]),
    remove: (path) => Effect.sync(() => void events.push(`remove ${path}`)),
    claim: (id) =>
      Effect.gen(function* () {
        events.push(`claim ${id}`)
        atClaim.push(listening())
        yield* Effect.addFinalizer(() => Effect.sync(() => void events.push(`release ${id}`)))
        return { ok: true } as const
      }),
    readSeeds: () => Effect.succeed({ names: [], refused: [] }),
    agent: () => Effect.die('unused'),
    verify: () => Effect.die('unused'),
    now: () => 0,
    stamp: () => 's1',
    abort,
    prepare: () => Effect.sync(() => void events.push('prepare')),
  }
  const parts: VerifyRunParts = {
    checkoutRoot: Effect.succeed(over.root ?? '/repo'),
    exists: (path) =>
      Effect.sync(() => {
        events.push(`exists ${path}`)
        return over.exists !== false
      }),
    cwd: () => '/repo/sub',
    // A live run has no abort of its own: the command takes the process's signals itself.
    ...(over.live === true ? {} : { abort }),
  }
  const world = { log: (l: string) => void out.push(l), err: (l: string) => void out.push(l) }
  return { events, gits, out, abort, atCut, atClaim, branch: { open: () => Effect.succeed(session) }, parts, world }
}

const options = (over: Partial<VerifyOptions> = {}): VerifyOptions => ({
  cases: 'tickets/1/cases.md',
  base: null,
  env: 'web',
  project: null,
  keep: false,
  seed: null,
  out: null,
  ...over,
})

const refusing: EnvironmentPort = () => Effect.die('the environment must not start')

describe('verify run --env in a worktree of its own', () => {
  it('cuts after the signals, removes on the way out, and reads the cases at the same relative path', async () => {
    const r = rig()
    // The cases path is taken from the working directory `/repo/sub`, so it is `sub/tickets/1/cases.md` in the tree.
    const code = await Effect.runPromise(
      verifyRunInWorktree(options(), r.world, r.branch, r.parts, refusing).pipe(Effect.catch(() => Effect.succeed(2))),
    )
    expect(code).toBe(2)
    expect(r.events).toContain('exists /wt/verify-run.s1/sub/tickets/1/cases.md')
    expect(r.gits).toContainEqual(['worktree', 'add', '--force', '--detach', '/wt/verify-run.s1', 'abcdef1234567890'])
    expect(r.events.indexOf('claim verify-run.s1')).toBeLessThan(r.events.indexOf('cut'))
    expect(r.events.indexOf('remove /wt/verify-run.s1')).toBeLessThan(r.events.indexOf('release verify-run.s1'))
    expect(r.out).toContain('worktree: /wt/verify-run.s1')
    expect(r.out).toContain('cut from studio at abcdef123456')
  })

  it('refuses a cases path outside the repository before anything is cut', async () => {
    const r = rig()
    const code = await Effect.runPromise(
      verifyRunInWorktree(options({ cases: '../../etc/cases.md' }), r.world, r.branch, r.parts, refusing),
    )
    expect(code).toBe(2)
    expect(r.out.join('\n')).toContain('../../etc/cases.md is not inside the repository /repo')
    expect(r.events).not.toContain('cut')
    expect(r.events.some((e) => e.startsWith('claim'))).toBe(false)
  })

  it('a cases file that is not on the base is refused after the cut, names --here, and removes the worktree', async () => {
    const r = rig({ exists: false })
    const code = await Effect.runPromise(verifyRunInWorktree(options(), r.world, r.branch, r.parts, refusing))
    expect(code).toBe(2)
    expect(r.out.join('\n')).toContain('--here')
    expect(r.out.join('\n')).toContain('tickets/1/cases.md')
    expect(r.events).toContain('remove /wt/verify-run.s1')
    expect(r.events).not.toContain('prepare')
  })

  it('Ctrl+C while the worktree is being cut removes it and exits 130', async () => {
    const r = rig({ hangAdd: true })
    setTimeout(() => r.abort.abort(), 20)
    const code = await Effect.runPromise(verifyRunInWorktree(options(), r.world, r.branch, r.parts, refusing))
    expect(code).toBe(130)
    expect(r.events).toContain('remove /wt/verify-run.s1')
  })

  it('takes SIGINT, SIGTERM and SIGHUP before the claim and the cut, and gives them back', async () => {
    const before = listening()
    const r = rig({ live: true, exists: false })
    await Effect.runPromise(verifyRunInWorktree(options(), r.world, r.branch, r.parts, refusing))
    expect(r.atClaim).toHaveLength(1)
    expect(r.atCut).toHaveLength(1)
    for (const seen of [r.atClaim[0], r.atCut[0]]) expect(seen).toEqual(before.map((n) => n + 1))
    expect(listening()).toEqual(before)
  })

  it('a real SIGINT while the worktree is being cut removes it and exits 130', async () => {
    const handlers: (() => void)[] = []
    const on = vi.spyOn(process, 'on').mockImplementation(((event: string, fn: () => void) => {
      if (event === 'SIGINT') handlers.push(fn)
      return process
    }) as never)
    const off = vi.spyOn(process, 'off').mockImplementation((() => process) as never)
    try {
      const r = rig({ live: true, hangAdd: true })
      setTimeout(() => handlers.forEach((h) => h()), 20)
      const code = await Effect.runPromise(verifyRunInWorktree(options(), r.world, r.branch, r.parts, refusing))
      expect(handlers).toHaveLength(1)
      expect(code).toBe(130)
      expect(r.events).toContain('remove /wt/verify-run.s1')
    } finally {
      on.mockRestore()
      off.mockRestore()
    }
  })

  it('--keep uses the namespace nothing sweeps', async () => {
    const r = rig({ exists: false })
    await Effect.runPromise(verifyRunInWorktree(options({ keep: true }), r.world, r.branch, r.parts, refusing))
    expect(r.gits).toContainEqual([
      'worktree',
      'add',
      '--force',
      '--detach',
      '/wt/verify-run-kept.s1',
      'abcdef1234567890',
    ])
    // A refusal before the environment was reached still removes it.
    expect(r.events).toContain('remove /wt/verify-run-kept.s1')
  })

  it('--here and --base cut nothing', async () => {
    for (const over of [{ here: true }, { env: null, base: 'http://x' }]) {
      const r = rig()
      await Effect.runPromise(
        verifyRunInWorktree(options({ cases: '/nonexistent/c.md', ...over }), r.world, r.branch, r.parts, refusing),
      ).catch(() => 2)
      expect(r.events).toEqual([])
    }
  })

  it('--here without --env is refused by name', async () => {
    const r = rig()
    const code = await Effect.runPromise(
      verifyRunInWorktree(options({ env: null, base: 'http://x', here: true }), r.world, r.branch, r.parts),
    )
    expect(code).toBe(2)
    expect(r.out.join('\n')).toContain('--here')
    expect(r.events).toEqual([])
  })
})
