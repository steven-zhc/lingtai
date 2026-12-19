/**
 * `seed write`, `merge` and `drop` (#1705) over fakes for git, the runtime and `verifySeed`: nothing here reaches
 * git, srt or `$HOME`.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { SeedEvent } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  type AgentRequest,
  type GitAnswer,
  type GitWhere,
  type SeedFacts,
  type SeedSession,
  type TryRequest,
  type TryResult,
  briefOf,
  changedPaths,
  seedDirsOf,
  seedDrop,
  seedMerge,
  seedNew,
} from '../src/seed-branch.ts'
import { WRITE_SEED_SKILL } from '../src/write-seed-skill.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const SKILL = readFileSync(resolve(ROOT, WRITE_SEED_SKILL), 'utf8')

const facts: SeedFacts = {
  project: 'shop',
  seeds: 'e2e/seeds',
  target: 'studio',
  limits: { wallMs: 1_000_000, turns: 100, usd: 10 },
  runtime: 'claude-code',
  worktreeOf: (id) => `/wt/${id}`,
  worktreesDir: '/wt',
}

const ok = (stdout = ''): GitAnswer => ({ code: 0, stdout, stderr: '' })
const no = (code = 1, stderr = ''): GitAnswer => ({ code, stdout: '', stderr })

interface Rig {
  session: SeedSession
  gits: { args: string[]; where: GitWhere | undefined }[]
  agents: AgentRequest[]
  tries: TryRequest[]
  files: Map<string, string>
  /** The ids claimed, in order. */
  claims: string[]
  out: string[]
  err: string[]
  world: { log: (l: string) => void; err: (l: string) => void }
}

/** `git` answers by the first matching rule; a rule is a prefix of the argument list. */
const rig = (options: {
  git?: (args: string[], where: GitWhere | undefined, rig: Rig) => GitAnswer | undefined
  agent?: (request: AgentRequest, rig: Rig, call: number) => void
  verify?: (request: TryRequest, call: number) => TryResult
  files?: Record<string, string>
  seeds?: { names: string[]; refused: { name: string; reason: string }[] }
  skill?: Effect.Effect<string, Error>
  agentCost?: number
  list?: string[]
  /** Ids another command holds: a claim on one is refused. */
  held?: string[]
  /** Who the refusal names; null is a holder that did not name itself. */
  holder?: string | null
  seedsDir?: string
}): Rig => {
  const out: string[] = []
  const err: string[] = []
  const r: Rig = {
    gits: [],
    agents: [],
    tries: [],
    files: new Map(Object.entries(options.files ?? {})),
    claims: [],
    out,
    err,
    world: { log: (l) => void out.push(l), err: (l) => void err.push(l) },
    session: undefined as unknown as SeedSession,
  }
  let n = 0
  r.session = {
    facts: options.seedsDir === undefined ? facts : { ...facts, seeds: options.seedsDir },
    skill: options.skill ?? Effect.succeed(SKILL),
    fetch: Effect.void,
    git: (args, where) =>
      Effect.sync(() => {
        r.gits.push({ args, where })
        const answered = options.git?.(args, where, r)
        if (answered !== undefined) return answered
        if (args[0] === 'rev-parse' && args[1] === '--verify' && args[2]?.startsWith('refs/heads/'))
          return ok('cut111\n')
        if (args[0] === 'rev-parse' && args[1] === 'HEAD') {
          const commits = r.gits.filter((g) => g.args[0] === 'commit').length
          return ok(commits === 0 ? 'cut111\n' : `head${commits}\n`)
        }
        if (args[0] === 'diff' && args[1] === '--cached') return no(1)
        if (args[0] === 'diff') return ok('+++ the seed\n')
        if (args[0] === 'ls-remote') return ok('')
        return ok()
      }),
    checkedOut: () => Effect.succeed(null),
    readText: (path) => Effect.succeed(r.files.get(path) ?? null),
    list: () => Effect.succeed(options.list ?? []),
    remove: (path) => Effect.sync(() => void r.files.delete(path)),
    claim: (id) =>
      Effect.sync(() => {
        if (options.held?.includes(id) === true)
          return {
            ok: false,
            holder: options.holder === undefined ? 'lingtai pid 4242 on testhost' : options.holder,
          } as const
        r.claims.push(id)
        return { ok: true } as const
      }),
    readSeeds: () => Effect.succeed(options.seeds ?? { names: ['admins'], refused: [] }),
    agent: (request) =>
      Effect.sync(() => {
        r.agents.push(request)
        options.agent?.(request, r, r.agents.length)
        return { turns: 3, durationMs: 1000, costUsd: options.agentCost ?? 0.5, failure: null }
      }),
    verify: (request) =>
      Effect.sync(() => {
        r.tries.push(request)
        request.tally('seed-model', 0.01, 100)
        return options.verify?.(request, r.tries.length) ?? { code: 0, lines: ['took'], seedsLog: '/work/seeds.log' }
      }),
    now: () => 0,
    stamp: () => `s${(n += 1)}`,
    abort: new AbortController(),
  }
  return r
}

const parts = (r: Rig) => ({ open: () => Effect.succeed(r.session) })

/** `git status` as the agent left it. */
const status = (...entries: string[]) => `${entries.join('\0')}\0`

describe('the write-seed skill', () => {
  it('names the rules, through the pre-check and cookies', () => {
    // 1 SEED.md
    for (const word of ['name', 'description', 'params', 'run:', 'taken-if:', 'taken-when:'])
      expect(SKILL).toContain(word)
    // 2 the order
    const order = ['API', 'CLI or its framework', 'SQL', 'copied directory'].map((w) => SKILL.indexOf(w))
    expect(order.every((i) => i >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // 3 what it may reach
    for (const word of ['`env`', '{run:dir}', '{port:<name>}']) expect(SKILL).toContain(word)
    expect(SKILL).toContain('Never change the application')
    // 4 the try
    expect(SKILL).toContain('lingtai seed run --name <name>')
    expect(SKILL).toContain('seeds.log')
    // 5 reuse, and the lowest kind
    expect(SKILL).toContain('Reuse first')
    expect(SKILL).toContain('**lowest** kind')
    // needs
    expect(SKILL).toContain('needs:')
    expect(SKILL).toContain('run the project seed first')
    // the pre-check
    expect(SKILL).toContain('taken-if: node taken.ts --order "$order"')
    // the two commands and what they answer
    for (const word of ['"taken": true', '"made": true', '"is_error": true', 'last line of its stdout']) {
      expect(SKILL).toContain(word)
    }
    expect(SKILL).toContain('`is_error` is not `taken: false`')
    // params are environment variables, and a seed never rests on data that happens to be there
    expect(SKILL).toContain('The two commands, and what they answer')
    expect(SKILL).toContain('Never inside single quotes')
    expect(SKILL).toContain('os.environ["book"]')
    expect(SKILL).toContain('Never rest on data that happens to be there')
    expect(SKILL).toContain('If the parent seed does not exist yet, still declare it')
    // 6 cookies
    expect(SKILL).toContain('{run:dir}/cookies.txt')
    expect(SKILL).toContain('-c')
  })

  it('is what the brief carries, and the brief says Lingtai does the trying', () => {
    const brief = briefOf({
      skill: SKILL,
      sentence: 'admins exist',
      seeds: 'e2e/seeds',
      target: 'studio',
      name: null,
      notes: [],
    })
    expect(brief).toContain(SKILL.trimEnd())
    expect(brief).toContain('admins exist')
    expect(brief).toContain('exactly one seed directory')
    expect(brief).toContain('the lowest kind of data the sentence needs')
    expect(brief).toContain('Change nothing outside it.')
    expect(brief).toContain('Lingtai tries the seed after your turn. Do not run `lingtai`')
  })
})

describe('reading the agent’s diff', () => {
  it('lists paths, and the origin of a rename as a path it touched', () => {
    expect(changedPaths(status('?? e2e/seeds/a/SEED.md', ' M README.md', 'R  new.md', 'old.md'))).toEqual([
      { status: '??', path: 'e2e/seeds/a/SEED.md' },
      { status: ' M', path: 'README.md' },
      { status: 'R ', path: 'new.md' },
      { status: 'R ', path: 'old.md' },
    ])
  })

  it('finds the seed directories and what is outside them', () => {
    expect(
      seedDirsOf('e2e/seeds', [
        'e2e/seeds/a/SEED.md',
        'e2e/seeds/a/x/y',
        'e2e/seeds/b/SEED.md',
        'app.ts',
        'e2e/seeds/loose.md',
      ]),
    ).toEqual({
      dirs: ['a', 'b'],
      outside: ['app.ts', 'e2e/seeds/loose.md'],
    })
  })
})

describe('the seeds directory as the recipe writes it', () => {
  it('is the directory git reports, whichever way it is spelled', () => {
    for (const seeds of ['./e2e/seeds', 'e2e//seeds/', '././e2e/seeds/', 'e2e/./seeds']) {
      expect(seedDirsOf(seeds, ['e2e/seeds/admins/SEED.md', 'app.ts'])).toEqual({
        dirs: ['admins'],
        outside: ['app.ts'],
      })
    }
  })
})

describe('seed write', () => {
  const wrote = status('?? e2e/seeds/admins/SEED.md')

  it('cuts a worktree from the target, runs the agent with the skill, commits, pushes under an empty lease, tries it, prints the diff', async () => {
    const r = rig({ git: (args) => (args[0] === 'status' ? ok(wrote) : undefined) })
    const code = await Effect.runPromise(
      seedNew({ sentence: 'admins exist', project: null, env: null }, r.world, parts(r)),
    )
    expect(code).toBe(0)
    // Cut from the target branch of the mirror, detached, in a worktree of Lingtai's own.
    const add = r.gits.find((g) => g.args[0] === 'worktree' && g.args[1] === 'add')!
    expect(add.args.slice(2, 4)).toEqual(['--force', '--detach'])
    expect(add.args.at(-1)).toBe('cut111')
    expect(add.where?.write).toBe(true)
    // The agent ran in it, briefed with the skill.
    expect(r.agents).toHaveLength(1)
    expect(r.agents[0]!.cwd).toMatch(/^\/wt\/seed-pending\./)
    expect(r.agents[0]!.prompt).toContain(SKILL.trimEnd())
    // The name came off the diff: the worktree moved, and the branch was pushed with an empty lease.
    expect(
      r.gits.some((g) => g.args[0] === 'worktree' && g.args[1] === 'move' && g.args.at(-1) === '/wt/seed.admins'),
    ).toBe(true)
    const push = r.gits.find((g) => g.args[0] === 'push')!
    expect(push.args).toEqual([
      'push',
      'origin',
      'HEAD:refs/heads/seed/admins',
      '--force-with-lease=refs/heads/seed/admins:',
    ])
    expect(push.where).toEqual({ cwd: '/wt/seed.admins', remote: true })
    // Lingtai tried it, in its own process, over the seed worktree.
    expect(r.tries).toHaveLength(1)
    expect(r.tries[0]).toMatchObject({ name: 'admins', root: '/wt/seed.admins', sentence: 'admins exist' })
    expect(r.out).toContain('+++ the seed')
    expect(r.out.some((l) => l.startsWith('took'))).toBe(true)
    // One spend line: the agent and the try.
    expect(r.out.at(-1)).toMatch(/1 agent \(claude-code\) call.*1 seed-model call/)
  })

  it('briefs the next round with the verdict and the end of seeds.log, and pushes it as a fast-forward', async () => {
    const r = rig({
      git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
      files: { '/work/seeds.log': 'line one\nthe port was closed' },
      verify: (_q, call) =>
        call === 1
          ? { code: 1, lines: ['did not take: no row'], seedsLog: '/work/seeds.log' }
          : { code: 0, lines: ['took'], seedsLog: '/work/seeds.log' },
    })
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(0)
    expect(r.agents).toHaveLength(2)
    expect(r.agents[1]!.cwd).toBe('/wt/seed.admins')
    expect(r.agents[1]!.prompt).toContain('did not take: no row')
    expect(r.agents[1]!.prompt).toContain('the port was closed')
    const pushes = r.gits.filter((g) => g.args[0] === 'push')
    expect(pushes[1]!.args.at(-1)).toBe('--force-with-lease=refs/heads/seed/admins:head1')
    // Each round gets what is left of the one bound.
    expect(r.agents[1]!.limits.usd).toBeLessThan(r.agents[0]!.limits.usd!)
  })

  describe('a seed that repeats is tried twice (#1875)', () => {
    const line = (imprint: string, ended: 'took' | 'skipped', extra: Record<string, string> = {}): SeedEvent[] => [
      { kind: 'chain', names: ['admins'] },
      { kind: 'params', seed: 'admins', params: { title: 'Foundation', imprint, ...extra } },
      { kind: ended, seed: 'admins' },
    ]
    const tried = (second: SeedEvent[]): TryResult => ({
      code: 0,
      lines: ['took'],
      seedsLog: '/work/seeds.log',
      repeats: 'imprint',
      events: [...line('one', 'took'), ...second],
    })

    it('a second line that took ends took', async () => {
      const r = rig({
        git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
        verify: () => tried(line('two', 'took')),
      })
      const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
      expect(code).toBe(0)
      expect(r.agents).toHaveLength(1)
    })

    it('a second line that was skipped sends the agent back with the note, and another round runs', async () => {
      const r = rig({
        git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
        files: { '/work/seeds.log': 'admins: skipped (taken)' },
        verify: (_q, call) => (call === 1 ? tried(line('two', 'skipped')) : tried(line('two', 'took'))),
      })
      const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
      expect(code).toBe(0)
      expect(r.tries).toHaveLength(2)
      expect(r.agents).toHaveLength(2)
      expect(r.agents[1]!.prompt).toContain('a second admins with imprint changed was skipped as already there')
      expect(r.agents[1]!.prompt).toContain('admins: skipped (taken)')
    })

    it('a second line that chose the same value proves nothing: it could not be tried, and the agent is not sent back', async () => {
      const r = rig({
        git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
        verify: () => tried(line('one', 'skipped')),
      })
      const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
      expect(code).toBe(2)
      expect(r.agents).toHaveLength(1)
      expect(r.err.join('\n')).toContain('chose the same imprint')
    })

    it('a second line that changed another param too proves nothing either', async () => {
      const r = rig({
        git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
        verify: () => tried(line('two', 'took', { status: 'on loan' })),
      })
      const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
      expect(code).toBe(2)
      expect(r.err.join('\n')).toContain('changed status as well as imprint')
    })

    it('a second line that changed a parent seed param proves nothing either', async () => {
      const first: SeedEvent[] = [
        { kind: 'chain', names: ['login', 'admins'] },
        { kind: 'params', seed: 'login', params: { user: 'Alice' } },
        { kind: 'params', seed: 'admins', params: { title: 'Foundation', imprint: 'one' } },
        { kind: 'took', seed: 'admins' },
      ]
      const r = rig({
        git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
        verify: () => ({
          ...tried([]),
          events: [
            ...first,
            { kind: 'chain', names: ['login', 'admins'] },
            { kind: 'params', seed: 'login', params: { user: 'Bob' } },
            { kind: 'params', seed: 'admins', params: { title: 'Foundation', imprint: 'two' } },
            { kind: 'took', seed: 'admins' },
          ],
        }),
      })
      const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
      expect(code).toBe(2)
      expect(r.agents).toHaveLength(1)
      expect(r.err.join('\n')).toContain('login.user')
    })

    it('a seed that does not repeat is judged by its code alone, whatever the events say', async () => {
      const r = rig({
        git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
        verify: () => ({
          code: 0,
          lines: ['took'],
          seedsLog: '/work/seeds.log',
          repeats: null,
          events: line('one', 'skipped'),
        }),
      })
      const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
      expect(code).toBe(0)
    })
  })

  it('refuses an existing branch of that name, naming it, before anything is pushed or tried', async () => {
    const r = rig({
      git: (args) =>
        args[0] === 'status' ? ok(wrote) : args[0] === 'ls-remote' ? ok('abc123\trefs/heads/seed/admins\n') : undefined,
    })
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(2)
    expect(r.err.join('\n')).toContain('seed/admins already exists on origin')
    expect(r.gits.some((g) => g.args[0] === 'push')).toBe(false)
    expect(r.tries).toHaveLength(0)
    // The pending worktree is left, and is said to be the next `seed write`'s to remove: nothing addresses it by name.
    expect(r.out.join('\n')).toContain('removed by the next `lingtai seed write`')
  })

  it('removes the pending worktrees of commands that are gone, and leaves one that is held', async () => {
    const r = rig({
      list: ['seed-pending.old', 'seed-pending.live', 'seed.other'],
      held: ['seed-pending.live'],
      git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
    })
    const removed: string[] = []
    r.session.remove = (path) => Effect.sync(() => void removed.push(path))
    expect(await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))).toBe(0)
    expect(removed).toEqual(['/wt/seed-pending.old'])
    expect(r.out).toContain('worktree: removed /wt/seed-pending.old, left by a seed write that is gone')
    // Its own worktree is held from before it exists, and the seed's from before it moves.
    expect(r.claims).toContain('seed.admins')
    expect(r.claims.some((c) => c.startsWith('seed-pending.s'))).toBe(true)
  })

  it('refuses a name another seed command holds, and moves nothing', async () => {
    const r = rig({
      held: ['seed.admins'],
      git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
    })
    expect(await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))).toBe(2)
    expect(r.gits.some((g) => g.args[0] === 'worktree' && g.args[1] === 'move')).toBe(false)
    expect(r.gits.some((g) => g.args[0] === 'push')).toBe(false)
  })

  it('takes a seeds directory written with a leading ./ as the directory git reports', async () => {
    const r = rig({ seedsDir: './e2e/seeds/', git: (args) => (args[0] === 'status' ? ok(wrote) : undefined) })
    expect(await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))).toBe(0)
    expect(r.gits.find((g) => g.args[0] === 'add')!.args).toEqual(['add', '-A', '--', 'e2e/seeds/admins/'])
    expect(r.agents[0]!.prompt).toContain('e2e/seeds/<name>/')
    expect(r.tries).toHaveLength(1)
  })

  it('tries only what is committed: files git ignores are removed before the try, and the next brief says so', async () => {
    const order: string[] = []
    const r = rig({
      git: (args) => {
        if (args[0] === 'status') return ok(wrote)
        if (args[0] === 'ls-files') return ok('e2e/seeds/admins/fixture.sqlite\0')
        if (args[0] === 'clean') order.push('clean')
        return undefined
      },
      verify: (_q, call) => {
        order.push('try')
        return call === 1
          ? { code: 1, lines: ['did not take: no fixture'], seedsLog: null }
          : { code: 0, lines: ['took'], seedsLog: null }
      },
    })
    expect(await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))).toBe(0)
    expect(order.slice(0, 2)).toEqual(['clean', 'try'])
    expect(r.gits.find((g) => g.args[0] === 'clean')!.args).toEqual(['clean', '-f', '-f', '-d', '-X', '-q'])
    expect(r.agents[1]!.prompt).toContain('ignored by git')
    expect(r.agents[1]!.prompt).toContain('e2e/seeds/admins/fixture.sqlite')
  })

  it('stops not-taken when a round changes nothing new, keeping what was pushed, exit 1', async () => {
    let call = 0
    const r = rig({
      git: (args) => {
        if (args[0] === 'status') return ok(call++ === 0 ? wrote : '')
        if (args[0] === 'diff' && args[1] === '--cached') return call <= 1 ? no(1) : ok()
        return undefined
      },
      verify: () => ({ code: 1, lines: ['did not take: x'], seedsLog: '/work/seeds.log' }),
    })
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(1)
    expect(r.agents).toHaveLength(2)
    expect(r.out.some((l) => l.startsWith('not taken'))).toBe(true)
    expect(r.out).toContain('seeds.log: /work/seeds.log')
    expect(r.out.some((l) => l.includes('seed merge admins'))).toBe(true)
    expect(r.out.some((l) => l.includes('seed drop admins'))).toBe(true)
  })

  it('puts back what the agent changed outside the seed’s directory, and says so in the next brief', async () => {
    let call = 0
    const r = rig({
      git: (args) =>
        args[0] === 'status'
          ? ok(call++ === 0 ? status('?? e2e/seeds/admins/SEED.md', ' M app/main.ts') : wrote)
          : undefined,
      verify: (_q, n) =>
        n === 1
          ? { code: 1, lines: ['did not take: x'], seedsLog: null }
          : { code: 0, lines: ['took'], seedsLog: null },
    })
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(0)
    const restore = r.gits.find((g) => g.args[0] === 'restore')!
    expect(restore.args).toContain('app/main.ts')
    expect(restore.args).toContain('--source=cut111')
    expect(r.agents[1]!.prompt).toContain('app/main.ts')
    // Only the seed is staged.
    expect(r.gits.find((g) => g.args[0] === 'add')!.args).toEqual(['add', '-A', '--', 'e2e/seeds/admins/'])
  })

  it('counts a round with two seed directories, or a refused one, as not taken and says why in the next brief', async () => {
    let call = 0
    const r = rig({
      git: (args) =>
        args[0] === 'status'
          ? ok(call++ === 0 ? status('?? e2e/seeds/a/SEED.md', '?? e2e/seeds/b/SEED.md') : wrote)
          : undefined,
    })
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(0)
    expect(r.agents[1]!.prompt).toContain('more than one seed directory')
    const refused = rig({
      git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
      seeds: { names: [], refused: [{ name: 'admins', reason: 'no taken line' }] },
    })
    await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, refused.world, parts(refused)))
    expect(refused.agents[1]!.prompt).toContain('the seed admins is refused: no taken line')
  })

  // LocalLibrary, 2026-12-15: 27 rounds went by with nothing on screen but their numbers, each sent back the same way.
  it('says what each round is sent back with, and stops when a round would be sent back with what the last one was', async () => {
    const r = rig({
      git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
      seeds: { names: [], refused: [{ name: 'admins', reason: 'no taken line' }] },
    })
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(1)
    expect(r.agents).toHaveLength(2)
    expect(r.out.join('\n')).toContain('  sent back: the seed admins is refused: no taken line')
  })

  it('stops at once when the seed needs a parent that has no seed yet, and says to write that one first', async () => {
    const r = rig({
      git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
      seeds: {
        names: [],
        refused: [{ name: 'admins', reason: 'needs names "user", which is no seed under verify.seeds' }],
      },
    })
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(1)
    expect(r.agents).toHaveLength(1)
    expect(r.err.join('\n')).toContain(
      'admins needs user, which has no seed yet — write that one first (lingtai seed write "<a user>"), then this one again',
    )
  })

  it('sees what the agent committed itself, and a rename that leaves the seed’s directory', async () => {
    let call = 0
    const r = rig({
      git: (args) => {
        if (args[0] === 'rev-parse' && args[1] === 'HEAD' && call === 0) return ok('agentcommit\n')
        if (args[0] === 'status') return ok(call++ === 0 ? status('R  e2e/seeds/admins/SEED.md', 'app/old.ts') : '')
        return undefined
      },
    })
    await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(r.gits.find((g) => g.args[0] === 'reset')!.args).toEqual(['reset', '--soft', '-q', 'cut111'])
    // The origin of the rename is outside the seed's directory: put back, not committed.
    expect(r.gits.find((g) => g.args[0] === 'restore')!.args).toContain('app/old.ts')
  })

  it('counts the try against the one bound, hands it what is left, and does not try a round that spent it', async () => {
    const r = rig({
      git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
      verify: (_q, n) =>
        n === 1
          ? { code: 1, lines: ['did not take: x'], seedsLog: null }
          : { code: 0, lines: ['took'], seedsLog: null },
    })
    await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(r.tries[0]!.limits.usd).toBeCloseTo(9.5)
    // Round two's agent is given what the first agent and the first try spent: 0.5 + 0.01.
    expect(r.agents[1]!.limits.usd).toBeCloseTo(9.49)
    expect(r.tries[1]!.limits.usd).toBeCloseTo(8.99)

    const broke = rig({ git: (args) => (args[0] === 'status' ? ok(wrote) : undefined), agentCost: 10 })
    const code = await Effect.runPromise(
      seedNew({ sentence: 's', project: null, env: null }, broke.world, parts(broke)),
    )
    expect(code).toBe(1)
    expect(broke.tries).toHaveLength(0)
    // What was written is still pushed and offered to the person.
    expect(broke.gits.some((g) => g.args[0] === 'push')).toBe(true)
    expect(broke.out.some((l) => l.includes('not taken: the bound is spent'))).toBe(true)
  })

  it('ends not taken when the try was stopped by the bound it was given', async () => {
    const r = rig({
      git: (args) => (args[0] === 'status' ? ok(wrote) : undefined),
      verify: () => ({ code: 130, lines: [], seedsLog: null, exhausted: 'budget' }),
    })
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(1)
    expect(r.agents).toHaveLength(1)
    expect(r.out.some((l) => l.includes('not taken: the bound is spent'))).toBe(true)
  })

  it('refuses before anything is made when the skill cannot be read', async () => {
    const r = rig({ skill: Effect.fail(new Error('ENOENT')) })
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(2)
    expect(r.err.join('\n')).toContain('the write-seed skill could not be read: ENOENT')
    expect(r.gits).toHaveLength(0)
    expect(r.agents).toHaveLength(0)
  })

  it('stops with 130 on Ctrl+C after the agent’s turn, committing nothing new', async () => {
    const r = rig({ git: (args) => (args[0] === 'status' ? ok(wrote) : undefined) })
    r.session.abort!.abort()
    const code = await Effect.runPromise(seedNew({ sentence: 's', project: null, env: null }, r.world, parts(r)))
    expect(code).toBe(130)
    expect(r.gits.some((g) => g.args[0] === 'commit')).toBe(false)
    expect(r.tries).toHaveLength(0)
  })
})

describe('seed drop', () => {
  it('removes the worktree and the branch, and says which was absent', async () => {
    const r = rig({ git: (args) => (args[0] === 'ls-remote' ? ok('abc\trefs/heads/seed/admins\n') : undefined) })
    r.session.list = () => Effect.succeed(['seed.admins'])
    const code = await Effect.runPromise(seedDrop({ name: 'admins', project: null }, r.world, parts(r)))
    expect(code).toBe(0)
    expect(r.out).toContain('worktree: removed /wt/seed.admins')
    expect(r.out).toContain('branch: deleted seed/admins on origin')
    expect(r.gits.find((g) => g.args[0] === 'push')!.args).toEqual([
      'push',
      'origin',
      '--delete',
      '--force-with-lease=refs/heads/seed/admins:abc',
      'refs/heads/seed/admins',
    ])
    const none = rig({})
    await Effect.runPromise(seedDrop({ name: 'admins', project: null }, none.world, parts(none)))
    expect(none.out).toEqual([
      'worktree: none at /wt/seed.admins',
      'worktree: none at /wt/seed-merge.admins',
      'branch: seed/admins is not on origin',
    ])
  })

  it('removes the worktree a merge that did not finish left', async () => {
    const r = rig({ list: ['seed.admins', 'seed-merge.admins'] })
    const code = await Effect.runPromise(seedDrop({ name: 'admins', project: null }, r.world, parts(r)))
    expect(code).toBe(0)
    expect(r.out).toContain('worktree: removed /wt/seed-merge.admins')
  })

  it('removes nothing from a worktree another seed command holds', async () => {
    for (const held of ['seed.admins', 'seed-merge.admins']) {
      const r = rig({
        list: ['seed.admins', 'seed-merge.admins'],
        held: [held],
        git: (args) => (args[0] === 'ls-remote' ? ok('abc\trefs/heads/seed/admins\n') : undefined),
      })
      const removed: string[] = []
      r.session.remove = (path) => Effect.sync(() => void removed.push(path))
      expect(await Effect.runPromise(seedDrop({ name: 'admins', project: null }, r.world, parts(r)))).toBe(2)
      expect(removed).toEqual([])
      expect(r.gits.some((g) => g.args[0] === 'push' || g.args[0] === 'worktree')).toBe(false)
      expect(r.err.join('\n')).toContain('is in use by another seed command')
      expect(r.err.join('\n')).toContain('lingtai pid 4242 on testhost')
    }
  })

  it('never takes a remote it could not read for an absent branch', async () => {
    const r = rig({ git: (args) => (args[0] === 'ls-remote' ? no(128, 'could not read') : undefined) })
    const code = await Effect.runPromise(seedDrop({ name: 'admins', project: null }, r.world, parts(r)))
    expect(code).toBe(2)
    expect(r.err.join('\n')).toContain('could not read')
  })
})

describe('seed merge', () => {
  /** A remote whose `studio` is at `studio0` and `seed/admins` at `seed1`. */
  const remote = (args: string[], moved?: string): GitAnswer | undefined => {
    if (args[0] === 'ls-remote') {
      if (args[3] === 'refs/heads/seed/admins') return ok('seed1\trefs/heads/seed/admins\n')
      if (args[3] === 'refs/heads/studio') return ok(`${moved ?? 'studio0'}\trefs/heads/studio\n`)
    }
    if (args[0] === 'merge-base') return no(1)
    if (args[0] === 'rev-parse' && args[1] === '--verify') return ok('studio0\n')
    return undefined
  }

  it('merges in a worktree of its own, pushes under a lease, deletes the branch, removes both worktrees', async () => {
    const r = rig({ git: (args) => remote(args) })
    const code = await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))
    expect(code).toBe(0)
    const merge = r.gits.find((g) => g.args[0] === 'merge')!
    expect(merge.args).toEqual(['merge', '--no-ff', '-m', 'merge seed/admins', 'seed1'])
    expect(merge.where?.cwd).toBe('/wt/seed-merge.admins')
    const pushes = r.gits.filter((g) => g.args[0] === 'push').map((g) => g.args)
    expect(pushes[0]).toEqual([
      'push',
      'origin',
      'HEAD:refs/heads/studio',
      '--force-with-lease=refs/heads/studio:studio0',
    ])
    expect(pushes[1]).toEqual([
      'push',
      'origin',
      '--delete',
      '--force-with-lease=refs/heads/seed/admins:seed1',
      'refs/heads/seed/admins',
    ])
    expect(r.agents).toHaveLength(0)
    expect(r.gits.filter((g) => g.args[0] === 'worktree' && g.args[1] === 'prune').length).toBeGreaterThan(0)
  })

  it('refuses when the target moved before the push, removing nothing', async () => {
    const r = rig({ git: (args) => remote(args, 'studio9') })
    const code = await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))
    expect(code).toBe(2)
    expect(r.err.join('\n')).toContain('studio moved to studio9')
    expect(r.gits.some((g) => g.args[0] === 'push')).toBe(false)
  })

  it('goes straight to the cleanup when the branch is already in the target', async () => {
    const r = rig({ git: (args) => (args[0] === 'merge-base' ? ok() : remote(args)) })
    const code = await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))
    expect(code).toBe(0)
    expect(r.gits.some((g) => g.args[0] === 'merge')).toBe(false)
    expect(r.out[0]).toContain('already in studio')
  })

  it('refuses where the target is checked out in a local remote', async () => {
    const r = rig({ git: (args) => remote(args) })
    r.session.checkedOut = () => Effect.succeed('/home/me/shop')
    const code = await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))
    expect(code).toBe(2)
    expect(r.err.join('\n')).toContain('studio is checked out at /home/me/shop')
  })

  const conflicted = (parentsAfter: string, inProgress: boolean) =>
    rig({
      git: (args) => {
        if (args[0] === 'merge') return no(1, 'CONFLICT')
        if (args[0] === 'diff' && args[1] === '--name-only') return ok('e2e/seeds/admins/SEED.md\n')
        if (args[0] === 'rev-list') return ok(`mergeX ${parentsAfter}\n`)
        if (args[0] === 'rev-parse' && args[1] === '-q') return inProgress ? ok('seed1\n') : no(1)
        return remote(args)
      },
    })

  it('hands a conflict to one bounded agent and reads the answer off the graph', async () => {
    const r = conflicted('studio0 seed1', false)
    const code = await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))
    expect(code).toBe(0)
    expect(r.agents).toHaveLength(1)
    expect(r.agents[0]!.cwd).toBe('/wt/seed-merge.admins')
    expect(r.agents[0]!.limits).toEqual(facts.limits)
    expect(r.agents[0]!.prompt).toContain('e2e/seeds/admins/SEED.md')
    expect(r.gits.some((g) => g.args[0] === 'push')).toBe(true)
  })

  it('leaves an unresolved merge in its worktree and says how to finish it', async () => {
    for (const r of [
      conflicted('studio0', false),
      conflicted('studio0 seed1', true),
      conflicted('other seed1', false),
    ]) {
      const code = await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))
      expect(code).toBe(1)
      const said = r.err.join('\n')
      expect(said).toContain('git -C /wt/seed-merge.admins status')
      expect(said).toContain('git -C /wt/seed-merge.admins push origin HEAD:studio')
      expect(r.gits.some((g) => g.args[0] === 'push')).toBe(false)
      expect(r.gits.some((g) => g.args[0] === 'update-ref')).toBe(false)
    }
  })

  it('deletes an already-landed branch only at the commit it checked, and removes nothing when that has moved', async () => {
    const r = rig({ git: (args) => (args[0] === 'merge-base' ? ok() : remote(args)) })
    await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))
    const del = r.gits.find((g) => g.args[0] === 'push')!
    expect(del.args).toContain('--force-with-lease=refs/heads/seed/admins:seed1')
    // One read of the branch, not a second one whose answer would be deleted unchecked.
    expect(r.gits.filter((g) => g.args[0] === 'ls-remote' && g.args[3] === 'refs/heads/seed/admins')).toHaveLength(1)

    const moved = rig({
      git: (args) => (args[0] === 'push' ? no(1, 'stale info') : args[0] === 'merge-base' ? ok() : remote(args)),
    })
    const code = await Effect.runPromise(seedMerge({ name: 'admins', project: null }, moved.world, parts(moved)))
    // In the target already, so it is not "not merged": the branch is what is left, and is said to be.
    expect(code).toBe(1)
    expect(moved.err.join('\n')).toContain('seed/admins is in studio, but the cleanup did not finish')
    expect(moved.err.join('\n')).not.toContain('not merged')
    expect(moved.gits.some((g) => g.args[0] === 'update-ref' || g.args[0] === 'prune')).toBe(false)
    expect(moved.gits.some((g) => g.args[0] === 'worktree' && g.args[1] === 'prune')).toBe(false)
  })

  it('says the seed is merged when the branch cannot be deleted after the push, and not that it was not merged', async () => {
    const r = rig({
      git: (args) => (args[0] === 'push' && args.includes('--delete') ? no(1, 'remote rejected') : remote(args)),
    })
    const code = await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))
    expect(code).toBe(1)
    expect(r.gits.filter((g) => g.args[0] === 'push')).toHaveLength(2)
    expect(r.err.join('\n')).toContain('seed/admins is in studio, but the cleanup did not finish')
    expect(r.err.join('\n')).toContain('remote rejected')
    expect(r.err.join('\n')).not.toContain('not merged')

    // A cleanup that fails after the branch is gone is the same.
    const cleanup = rig({
      git: (args) => (args[0] === 'worktree' && args[1] === 'prune' ? no(1, 'locked') : remote(args)),
    })
    expect(await Effect.runPromise(seedMerge({ name: 'admins', project: null }, cleanup.world, parts(cleanup)))).toBe(1)
    expect(cleanup.err.join('\n')).toContain('is in studio, but the cleanup did not finish')
  })

  it('works on a worktree only after taking it, and does nothing where another seed command holds one', async () => {
    const ok1 = rig({ git: (args) => remote(args) })
    await Effect.runPromise(seedMerge({ name: 'admins', project: null }, ok1.world, parts(ok1)))
    expect(ok1.claims).toEqual(['seed.admins', 'seed-merge.admins'])

    // A `seed write` still writing in the seed's worktree, or a `seed merge` resolving in the merge's: not removed, and no
    // push, merge or replacement happens either.
    for (const held of ['seed.admins', 'seed-merge.admins']) {
      const r = rig({ list: ['seed.admins', 'seed-merge.admins'], held: [held], git: (args) => remote(args) })
      const removed: string[] = []
      r.session.remove = (path) => Effect.sync(() => void removed.push(path))
      expect(await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))).toBe(2)
      expect(removed).toEqual([])
      expect(r.gits.some((g) => ['push', 'merge', 'worktree', 'update-ref'].includes(g.args[0]!))).toBe(false)
      expect(r.err.join('\n')).toContain('is in use by another seed command')
    }
  })

  it('does not remove a merge worktree that holds unfinished work', async () => {
    const dirty = rig({
      list: ['seed-merge.admins'],
      git: (args) => (args[0] === 'status' ? ok(' M e2e/seeds/admins/SEED.md\n') : remote(args)),
    })
    const code = await Effect.runPromise(seedMerge({ name: 'admins', project: null }, dirty.world, parts(dirty)))
    expect(code).toBe(2)
    expect(dirty.err.join('\n')).toContain('left work at /wt/seed-merge.admins')
    expect(dirty.gits.some((g) => g.args[0] === 'worktree')).toBe(false)

    // A clean leftover that holds nothing the target lacks is replaced.
    const clean = rig({
      list: ['seed-merge.admins'],
      git: (args) =>
        args[0] === 'status'
          ? ok('')
          : args[0] === 'rev-parse' && args[1] === '-q'
            ? no(1)
            : args[0] === 'merge-base' && args[2] === 'HEAD'
              ? ok()
              : remote(args),
    })
    expect(await Effect.runPromise(seedMerge({ name: 'admins', project: null }, clean.world, parts(clean)))).toBe(0)
  })

  it('keeps an unfinished merge worktree when the seed turns out to have landed, and removes an empty one', async () => {
    const landed = (args: string[]): GitAnswer | undefined => (args[0] === 'merge-base' ? ok() : remote(args))
    const work = rig({
      list: ['seed.admins', 'seed-merge.admins'],
      git: (args, where) =>
        args[0] === 'status'
          ? ok(where?.cwd === '/wt/seed-merge.admins' ? 'UU e2e/seeds/admins/SEED.md\n' : '')
          : args[0] === 'rev-parse' && args[1] === '-q'
            ? no(1)
            : landed(args),
    })
    const removed: string[] = []
    const remove = work.session.remove
    work.session.remove = (path) => {
      removed.push(path)
      return remove(path)
    }
    expect(await Effect.runPromise(seedMerge({ name: 'admins', project: null }, work.world, parts(work)))).toBe(0)
    expect(removed).not.toContain('/wt/seed-merge.admins')
    expect(removed).toContain('/wt/seed.admins')
    expect(work.err.join('\n')).toContain('left work at /wt/seed-merge.admins')

    const empty = rig({
      list: ['seed-merge.admins'],
      git: (args) =>
        args[0] === 'status' ? ok('') : args[0] === 'rev-parse' && args[1] === '-q' ? no(1) : landed(args),
    })
    const gone: string[] = []
    const removeEmpty = empty.session.remove
    empty.session.remove = (path) => {
      gone.push(path)
      return removeEmpty(path)
    }
    expect(await Effect.runPromise(seedMerge({ name: 'admins', project: null }, empty.world, parts(empty)))).toBe(0)
    expect(gone).toContain('/wt/seed-merge.admins')
  })

  it('removes a clean merge it did not push, so running it again is safe, and keeps one an agent resolved', async () => {
    const r = rig({ git: (args) => remote(args, 'studio9') })
    const removed: string[] = []
    r.session.remove = (path) => Effect.sync(() => void removed.push(path))
    await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))
    expect(removed).toContain('/wt/seed-merge.admins')

    const resolved = conflicted('studio0 seed1', false)
    const kept: string[] = []
    resolved.session.remove = (path) => Effect.sync(() => void kept.push(path))
    const base = resolved.session.git
    resolved.session.git = (args, where) =>
      args[0] === 'ls-remote' && args[3] === 'refs/heads/studio'
        ? Effect.succeed(ok('studio9\trefs/heads/studio\n'))
        : base(args, where)
    await Effect.runPromise(seedMerge({ name: 'admins', project: null }, resolved.world, parts(resolved)))
    expect(kept).not.toContain('/wt/seed-merge.admins')
    expect(resolved.err.join('\n')).toContain('the resolved merge is kept at /wt/seed-merge.admins')
  })

  it('merges nothing while the seed’s worktree holds a commit origin does not have, and removes nothing', async () => {
    const answers = (published: boolean) => (args: string[], where: GitWhere | undefined) =>
      args[0] === 'status'
        ? ok('')
        : args[0] === 'rev-parse' && args[1] === '-q'
          ? no(1)
          : args[0] === 'merge-base' && where?.cwd === '/wt/seed.admins'
            ? published
              ? ok()
              : no(1)
            : remote(args)
    // A correction committed after the push that failed: HEAD is not contained in the branch origin has.
    const kept = rig({ list: ['seed.admins'], git: answers(false) })
    const removed: string[] = []
    kept.session.remove = (path) => Effect.sync(() => void removed.push(path))
    expect(await Effect.runPromise(seedMerge({ name: 'admins', project: null }, kept.world, parts(kept)))).toBe(2)
    expect(kept.err.join('\n')).toContain('/wt/seed.admins holds work that is not on origin')
    expect(kept.gits.some((g) => g.args[0] === 'merge' || g.args[0] === 'push')).toBe(false)
    expect(removed).toEqual([])
    // The same worktree with nothing more than origin has is merged and removed as before.
    const same = rig({ list: ['seed.admins'], git: answers(true) })
    expect(await Effect.runPromise(seedMerge({ name: 'admins', project: null }, same.world, parts(same)))).toBe(0)
  })

  it('does not push a conflict resolution whose corrections were left uncommitted, and keeps the worktree', async () => {
    const r = conflicted('studio0 seed1', false)
    const base = r.session.git
    r.session.git = (args, where) =>
      args[0] === 'status' ? Effect.succeed(ok(' M e2e/seeds/admins/SEED.md\n')) : base(args, where)
    const kept: string[] = []
    r.session.remove = (path) => Effect.sync(() => void kept.push(path))
    expect(await Effect.runPromise(seedMerge({ name: 'admins', project: null }, r.world, parts(r)))).toBe(1)
    expect(r.gits.some((g) => g.args[0] === 'push')).toBe(false)
    expect(kept).toEqual([])
  })

  it('prints what the conflict agent spent, on the way out whichever way that is', async () => {
    const ok1 = conflicted('studio0 seed1', false)
    await Effect.runPromise(seedMerge({ name: 'admins', project: null }, ok1.world, parts(ok1)))
    expect(ok1.out.at(-1)).toMatch(/1 agent \(claude-code\) call \$0\.5000/)
    expect(ok1.out.some((l) => l.includes('ran 3 turns'))).toBe(true)
    const bad = conflicted('studio0', false)
    await Effect.runPromise(seedMerge({ name: 'admins', project: null }, bad.world, parts(bad)))
    expect(bad.out.at(-1)).toMatch(/1 agent \(claude-code\) call/)
  })
})
