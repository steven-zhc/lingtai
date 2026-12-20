import { resolve } from 'node:path'

/**
 * `lingtai verify init` (#1706) over a scripted agent, a fake environment, a Map of files whose exclusive create
 * refuses what is already there, and a `changeRecipe` that answers `stale` when the text it holds is not `expected`:
 * what is printed, what is asked, and what is written and in what order.
 */
import { RECIPE_PATH, resolveRecipe, verifyOf } from '@lingtai/recipe'
import { parseSeedMd } from '@lingtai/verify'
import { EnvironmentFailed } from '@lingtai/verify/environment'
import { Cause, Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { GitAnswer, GitWhere, SeedSession } from '../src/seed-branch.ts'
import {
  type AgentAsk,
  type InitFacts,
  type InitParts,
  MAX_TRIES,
  SKILL_AT,
  declares,
  draftPrompt,
  parseDraft,
  parseSeed,
  seedPrompt,
  tryStaged,
  trySeedWith,
  verifyInit,
  withNote,
} from '../src/verify-init.ts'

const RECIPE = `version: 2
branch:
  main: develop
repo:
  submodules: true
source:
  kinds: [bug, feature]
  exclude: [blocked]
env:
  required: [DATABASE_URL]
  plantAt: apps/web/.env.local
steps:
  proposed:
    - name: build
      run: pnpm verify
runtime:
  agent: claude-code
`
const RECIPE_PATH_AT = '/home/.lingtai/o/recipe.yml'
const FACTS: Omit<InitFacts, 'root'> = {
  project: 'o',
  recipePath: RECIPE_PATH_AT,
  seeds: 'e2e/seeds',
  example: 'e2e/example.md',
  seedModel: 'haiku',
  limits: { wallMs: 60_000 },
}
const DRAFT = { start: 'node serve.js', ports: { web: 'free' }, ready: 'http://127.0.0.1:{port:web}/' }
const SEED = {
  name: 'empty',
  files: [
    { path: 'SEED.md', text: '---\nname: empty\ndescription: nothing\nrun: make\ntaken-if: check\n---\nrun it\n' },
  ],
}
const ISO = '2026-12-07T10:00:00.000Z'
const BACKUP = `${RECIPE_PATH_AT}.${ISO}.bak`
const TARGET = 'lingtai-base'
const CUT = 'c0ffee000000111122223333'
const LANDED = 'beef00000000111122223333'

const ok = (stdout = ''): GitAnswer => ({ code: 0, stdout, stderr: '' })
const no = (code = 1, stderr = ''): GitAnswer => ({ code, stdout: '', stderr })

const answer = (a: unknown) => ({ answer: a, costUsd: 0.01, failure: null })
const failed = (step: string, tail: string) =>
  new EnvironmentFailed({ step, message: `${step} failed`, tail, interrupted: false })

interface World {
  out: string[]
  err: string[]
  asked: AgentAsk[]
  confirms: string[]
  started: string[]
  /** What exists, by path: the recipe, and every file a create made. */
  files: Map<string, string>
  changed: { text: string; expected: string }[]
  /** Every git the branch session was asked, with where. */
  gits: { args: string[]; where: GitWhere | undefined }[]
  /** The ids the session was asked to claim, in order. */
  claims: string[]
  /** The claims released, in order. */
  releases: string[]
  /** The worktrees removed, and the roots made ready. */
  removed: string[]
  prepared: string[]
  /** Everything that matters for order: agent turns, prepare, push, changeRecipe. */
  order: string[]
}

const harness = (
  over: {
    drafts?: unknown[]
    /** One entry per start: null starts, a failure fails. */
    starts?: (EnvironmentFailed | null)[]
    seed?: unknown
    /** The seed the agent answers on each seed ask, the last repeating; `seed` answers every ask when this is absent. */
    seeds?: unknown[]
    seedCode?: number
    /** One exit per try of the seed, the last repeating; a 1 prints the wrong step as the proof does. */
    seedCodes?: number[]
    /** The wrong step is printed whatever the exit, as a proof does before a later error (a state file that will not write). */
    seedSaysWrong?: boolean
    /** A line the proof complained of on `err`, as the reason it could not be proven. */
    seedComplaint?: string | string[]
    answers?: boolean[]
    recipe?: string | null
    files?: Record<string, string>
    /** The recipe changes under the person's hands between the read and the write. */
    changesUnder?: string
    refusal?: string | null
    example?: string
    exampleText?: Effect.Effect<string, unknown>
    /** The landing branch is checked out at this path in a local remote. */
    checkedOut?: string
    /** The landing branch is missing: the cut cannot read it. */
    noTarget?: boolean
    /** Ids another command holds. */
    held?: string[]
    /** Who the refusal names; null is a holder that did not name itself. */
    holder?: string | null
    /** The landing branch is at this sha when asked (the cut was CUT). */
    remote?: string
    /** The push answers this. */
    push?: GitAnswer
    /** `prepare` fails with this. */
    prepareFails?: string
    /** Ctrl+C is pressed while the push runs. */
    abortDuringPush?: AbortController
    /** Ctrl+C is pressed while the first read of the landing branch is pending. */
    abortDuringRead?: AbortController
    /** Ctrl+C is pressed while the read of the commit just made is pending. */
    abortDuringHead?: AbortController
    /** SIGTERM reaches the process while this question (1 = landing, 2 = replace) is open; the answer is then false. */
    abortAtConfirm?: { question: number; abort: AbortController }
    /** What the branch reads after the push: a descendant a daemon pushed meanwhile. */
    remoteAfterPush?: string
  } = {},
) => {
  const w: World = {
    out: [],
    err: [],
    asked: [],
    confirms: [],
    started: [],
    files: new Map(),
    changed: [],
    gits: [],
    claims: [],
    releases: [],
    removed: [],
    prepared: [],
    order: [],
  }
  let remoteNow = over.remote ?? CUT
  const session = {
    facts: {
      project: 'o',
      seeds: 'e2e/seeds',
      target: TARGET,
      limits: { wallMs: 60_000 },
      runtime: 'claude-code',
      worktreeOf: () => '/repo',
      worktreesDir: '/wt',
    },
    fetch: Effect.void,
    git: (args: string[], where?: GitWhere) =>
      Effect.sync(() => {
        w.gits.push({ args, where })
        if (args[0] === 'rev-parse' && args[1] === '--verify')
          return over.noTarget === true ? no(128, `fatal: not a valid ref ${args[2]}`) : ok(`${CUT}\n`)
        if (args[0] === 'rev-parse' && args[1] === 'HEAD') {
          over.abortDuringHead?.abort()
          return ok(`${LANDED}\n`)
        }
        if (args[0] === 'ls-remote') {
          const seen = remoteNow
          over.abortDuringRead?.abort()
          return ok(`${seen}\trefs/heads/${TARGET}\n`)
        }
        if (args[0] === 'push') {
          w.order.push('push')
          over.abortDuringPush?.abort()
          const answered = over.push ?? ok()
          if (answered.code === 0) remoteNow = over.remoteAfterPush ?? LANDED
          return answered
        }
        return ok()
      }),
    checkedOut: () => Effect.succeed(over.checkedOut ?? null),
    remove: (path: string) => Effect.sync(() => void w.removed.push(path)),
    list: () => Effect.succeed([]),
    claim: (id: string) =>
      Effect.gen(function* () {
        w.claims.push(id)
        if (over.held?.includes(id) === true)
          return {
            ok: false,
            holder: over.holder === undefined ? 'lingtai pid 4242 on testhost' : over.holder,
          } as const
        yield* Effect.addFinalizer(() => Effect.sync(() => void w.releases.push(id)))
        return { ok: true } as const
      }),
    stamp: () => 's1',
    prepare: () =>
      Effect.suspend(() => {
        w.prepared.push('/repo')
        w.order.push('prepare')
        return over.prepareFails === undefined ? Effect.void : Effect.fail(failed('prepared', over.prepareFails))
      }),
  } as unknown as SeedSession
  const branch = { open: () => Effect.succeed(session) }
  const recipe = over.recipe === undefined ? RECIPE : over.recipe
  if (recipe !== null) w.files.set(RECIPE_PATH_AT, recipe)
  for (const [p, t] of Object.entries(over.files ?? {})) w.files.set(p, t)
  const drafts = [...(over.drafts ?? [DRAFT])]
  const starts = [...(over.starts ?? [null])]
  const answers = [...(over.answers ?? [true])]
  const seedDrafts = [...(over.seeds ?? [])]
  const codes = [...(over.seedCodes ?? [over.seedCode ?? 0])]
  const parts: InitParts = {
    refusal: () => (over.refusal === undefined ? null : over.refusal),
    facts: () => Effect.succeed(over.example === undefined ? FACTS : { ...FACTS, example: over.example }),
    survey: () => Effect.succeed('SURVEY'),
    skillText: Effect.succeed('THE SKILL'),
    exampleText: over.exampleText ?? Effect.succeed('THE EXAMPLE'),
    agent: (ask) =>
      Effect.sync(() => {
        w.asked.push(ask)
        w.order.push(ask.runId.endsWith('-seed') ? 'seed' : 'draft')
        if (ask.runId.endsWith('-seed')) {
          if (seedDrafts.length > 0) return answer(seedDrafts.length > 1 ? seedDrafts.shift() : seedDrafts[0])
          return answer(over.seed === undefined ? SEED : over.seed)
        }
        return answer(drafts.length > 1 ? drafts.shift() : drafts[0])
      }),
    startEnvironment: ((_spec: unknown) =>
      Effect.gen(function* () {
        const next = starts.length > 1 ? starts.shift()! : starts[0]!
        w.started.push('start')
        if (next !== null) return yield* Effect.fail(next)
        return {
          base: 'http://127.0.0.1:4000',
          dir: '/run',
          ports: { web: { port: 4000, tcp: false } },
          processEnv: {},
          cwd: '/repo',
          reset: null,
        }
      })) as unknown as InitParts['startEnvironment'],
    trySeed: (_seed, _draft, _facts, _name, _tally, _abort, said, complained) =>
      Effect.sync(() => {
        const code = codes.length > 1 ? codes.shift()! : codes[0]!
        if (code === 1 || over.seedSaysWrong === true)
          said?.('did not take: step 4 — taken-if with params no line has made answered {"taken":true}')
        for (const c of [over.seedComplaint ?? []].flat()) complained?.(c)
        return code
      }),
    readRecipe: (path) => Effect.succeed(w.files.get(path) ?? null),
    confirm: (message, signal) =>
      Effect.promise(async () => {
        w.confirms.push(message)
        if (over.abortAtConfirm?.question === w.confirms.length) {
          // The question stays open until the signal it was handed fires, as a live prompt does; the signal arrives from outside.
          const { abort } = over.abortAtConfirm
          return new Promise<boolean>((resolve) => {
            signal.addEventListener('abort', () => resolve(false), { once: true })
            if (signal.aborted) resolve(false)
            setTimeout(() => abort.abort(), 0)
          })
        }
        // The change lands between the person's yes and the write.
        if (over.changesUnder !== undefined) w.files.set(RECIPE_PATH_AT, over.changesUnder)
        return answers.shift() ?? false
      }),
    create: (path, text) =>
      Effect.sync(() => {
        if (w.files.has(path)) return false
        w.files.set(path, text)
        return true
      }),
    changeRecipe: (_project, input) =>
      Effect.sync(() => {
        w.order.push('changeRecipe')
        w.changed.push(input)
        const held = w.files.get(RECIPE_PATH_AT)
        if (held !== input.expected) return { ok: false, reason: 'stale', message: 'changed on disk since' } as const
        w.files.set(RECIPE_PATH_AT, input.text)
        return { ok: true } as const
      }),
    now: () => ISO,
    ...(over.abortDuringPush === undefined &&
    over.abortDuringRead === undefined &&
    over.abortDuringHead === undefined &&
    over.abortAtConfirm === undefined
      ? {}
      : {
          abort: (over.abortDuringPush ?? over.abortDuringRead ?? over.abortDuringHead ?? over.abortAtConfirm?.abort)!,
        }),
  }
  const run = (name = 'web') =>
    Effect.runPromise(
      Effect.scoped(
        verifyInit(
          { project: null, name },
          { log: (l) => void w.out.push(l), err: (l) => void w.err.push(l) },
          parts,
          branch,
        ),
      ),
    )
  return { w, run, branch }
}

const seedPath = '/repo/e2e/seeds/empty/SEED.md'
const skillPath = `/repo/${SKILL_AT}`

describe('the generic example (#1770)', () => {
  const said = 'is the example the acceptance agent follows when it writes cases'

  it('is written at verify.example, and the person is told what it is for', async () => {
    const { w, run } = harness()
    expect(await run()).toBe(0)
    expect(w.files.get('/repo/e2e/example.md')).toBe('THE EXAMPLE')
    expect(w.out).toContain('✓ wrote /repo/e2e/example.md')
    const line = w.out.find((l) => l.includes(said))!
    expect(line).toContain('editing it changes how cases are written')
    expect(line).toContain('may be left as it is')
  })

  it('is written at a nested path when verify.example names one', async () => {
    const { w, run } = harness({ example: 'qa/cases/shape.md' })
    expect(await run()).toBe(0)
    expect(w.files.get('/repo/qa/cases/shape.md')).toBe('THE EXAMPLE')
  })

  it('is left alone where a file is already there, and the line is not printed', async () => {
    const { w, run } = harness({ files: { '/repo/e2e/example.md': 'MINE' } })
    expect(await run()).toBe(0)
    expect(w.files.get('/repo/e2e/example.md')).toBe('MINE')
    expect(w.out).toContain(`left alone, it exists on ${TARGET}: e2e/example.md`)
    expect(w.out.join('\n')).not.toContain(said)
  })

  it('writes nothing, and exits 2, where the template cannot be read', async () => {
    const { w, run } = harness({ exampleText: Effect.fail(new Error('cannot read the example template at /x')) })
    expect(await run()).toBe(2)
    expect(w.err.join('\n')).toContain('cannot read the example template at /x; nothing was written')
    expect(w.changed).toHaveLength(0)
    expect(w.files.has('/repo/e2e/example.md')).toBe(false)
    // the environment draft was paid for before the read, so the spend is still said
    expect(w.out.join('\n')).toMatch(/1 agent call \$0\.0100.*median/)
  })
})

describe('a draft that starts', () => {
  it('is printed with its try and its ports, and on yes is written with a backup, the seed and the skill', async () => {
    const { w, run } = harness()
    expect(await run()).toBe(0)
    const shown = w.out.join('\n')
    expect(shown).toContain('verify:')
    expect(shown).toContain('start: node serve.js')
    expect(shown).toContain('tried\n  started  ready answered at http://127.0.0.1:4000')
    expect(shown).toContain('  ports    web=4000')
    expect(shown).toContain('✓ seed empty proven')
    expect(shown).toContain('turns nothing on by itself')
    // The backup is the recipe the draft was shown against, byte for byte, written before the recipe changed.
    expect(w.files.get(BACKUP)).toBe(RECIPE)
    expect(w.changed).toHaveLength(1)
    expect(w.changed[0]!.expected).toBe(RECIPE)
    expect(w.files.get(RECIPE_PATH_AT)).toBe(w.changed[0]!.text)
    // The files in the repository, uncommitted, and listed.
    expect(w.files.get(seedPath)).toContain('name: empty')
    expect(w.files.get(seedPath)).not.toContain('Note:')
    expect(w.files.get(skillPath)).toBe('THE SKILL')
    expect(shown).toContain(`✓ wrote ${seedPath}`)
    expect(shown).toContain(`✓ wrote ${skillPath}`)
    expect(shown).not.toContain('commit them yourself')
    expect(shown).toContain(`landed on ${TARGET} at ${LANDED.slice(0, 12)}`)
    expect(w.out.at(-1)).toMatch(/2 agent calls \$0\.0200/)
  })

  it('is read back by the recipe: editedText creates a missing verify block', async () => {
    const { w, run } = harness()
    await run()
    const text = w.changed[0]!.text
    const resolved = await resolveRecipe(
      async (path, ref) => (`${ref}:${path}` === `develop:${RECIPE_PATH}` ? text : null),
      'develop',
    )
    expect(verifyOf(resolved.recipe).environments['web']).toMatchObject({
      start: 'node serve.js',
      'runs-on': 'local',
      run: 'ai',
    })
    expect(declares(text, 'web')).toBe(true)
  })

  it('asks before anything is written, and no is nothing written', async () => {
    const { w, run } = harness({ answers: [false] })
    expect(await run()).toBe(0)
    expect(w.confirms).toHaveLength(1)
    expect(w.files.size).toBe(1)
    expect(w.files.get(RECIPE_PATH_AT)).toBe(RECIPE)
    expect(w.out.join('\n')).toContain('the draft above is for copying')
  })

  it('a seed that is never proven is written with a note naming the step, and the agent was sent it each time', async () => {
    const { w, run } = harness({ seedCode: 1 })
    await run()
    expect(w.out.join('\n')).toContain('✗ seed empty was not proven after 3 tries')
    expect(w.files.get(seedPath)).toContain(
      '> Note: `lingtai verify init` tried this seed and a step answered wrong: step 4 — taken-if with params no line has made answered {"taken":true}.',
    )
    const seedAsks = w.asked.filter((a) => a.runId.endsWith('-seed'))
    expect(seedAsks).toHaveLength(3)
    expect(seedAsks[1]!.prompt).toContain('step 4 — taken-if with params no line has made answered {"taken":true}')
  })

  const seedWith = (body: string) => ({
    name: 'empty',
    files: [{ path: 'SEED.md', text: `---\nname: empty\n---\n${body}\n` }],
  })

  it('a seed proven on the second draft is the one that is written, not the first', async () => {
    const { w, run } = harness({ seedCodes: [1, 0], seeds: [seedWith('FIRST DRAFT'), seedWith('SECOND DRAFT')] })
    await run()
    expect(w.out.join('\n')).toContain('✓ seed empty proven')
    expect(w.files.get(seedPath)).toContain('SECOND DRAFT')
    expect(w.files.get(seedPath)).not.toContain('FIRST DRAFT')
    expect(w.files.get(seedPath)).not.toContain('> Note:')
  })

  it('a seed answered wrong and then stopped during the proof is written with could not be proven', async () => {
    const { w, run } = harness({ seedCodes: [1, 2], seeds: [seedWith('FIRST DRAFT'), seedWith('SECOND DRAFT')] })
    await run()
    expect(w.out.join('\n')).toContain('could not be proven')
    expect(w.files.get(seedPath)).toContain('SECOND DRAFT')
    expect(w.files.get(seedPath)).toContain('tried this seed and it could not be proven.')
    expect(w.files.get(seedPath)).not.toContain('a step answered wrong')
  })

  it('a step answered wrong and then an error (exit 2) is still the wrong step: sent back, and written with its note', async () => {
    const { w, run } = harness({ seedCode: 2, seedSaysWrong: true })
    await run()
    expect(w.asked.filter((a) => a.runId.endsWith('-seed'))).toHaveLength(3)
    expect(w.out.join('\n')).toContain('was not proven')
    expect(w.files.get(seedPath)).toContain('tried this seed and a step answered wrong: step 4')
  })

  it('a refused redraft writes the draft that was tried, with the note for the step it answered wrong', async () => {
    const { w, run } = harness({ seedCode: 1, seeds: [seedWith('FIRST DRAFT'), { name: 'empty' }] })
    await run()
    expect(w.out.join('\n')).toContain("the agent's next draft was refused")
    expect(w.files.get(seedPath)).toContain('FIRST DRAFT')
    expect(w.files.get(seedPath)).toContain('tried this seed and a step answered wrong: step 4')
  })

  it('a seed that could not be proven is written with the note and the first line of the reason', async () => {
    const { w, run } = harness({ seedCode: 2, seedComplaint: 'environment failure: start — exited with 1\nboom' })
    await run()
    expect(w.files.get(seedPath)).toContain(
      '> Note: `lingtai verify init` tried this seed and it could not be proven: environment failure: start — exited with 1.',
    )
    expect(w.files.get(seedPath)).not.toContain('boom')
  })

  it('a port that was held and replaced is not the reason the proof failed', async () => {
    const { w, run } = harness({
      seedCode: 2,
      seedComplaint: ['port 3000 is held by another process, using 3001', 'environment failure: start — exited with 1'],
    })
    await run()
    const note = w.files.get(seedPath)
    expect(note).toContain('it could not be proven: environment failure: start — exited with 1.')
    expect(note).not.toContain('port 3000')
  })

  it('a seed that could not be proven and only diagnostics were printed is written with no reason', async () => {
    const { w, run } = harness({ seedCode: 2, seedComplaint: 'port 3000 is held by another process, using 3001' })
    await run()
    expect(w.files.get(seedPath)).toContain('tried this seed and it could not be proven.')
  })

  it('a seed that could not be proven and said nothing is written with the note and no reason', async () => {
    const { w, run } = harness({ seedCode: 2 })
    await run()
    expect(w.files.get(seedPath)).toContain('tried this seed and it could not be proven.')
  })
})

describe('the example seed is tried where seeds run (#1874)', () => {
  const root = '/wt'
  const at = '/wt/e2e/seeds/empty'
  // A staging that remembers what is on its disk, so a release that did nothing is seen by the check after it.
  const staging = (opts: { present?: boolean; stuck?: boolean; stageFails?: boolean } = {}) => {
    const calls: string[] = []
    let there = opts.present ?? false
    return {
      calls,
      staging: {
        exists: (dir: string) => Effect.sync(() => (calls.push(`exists ${dir}`), there)),
        stage: (dir: string, name: string) =>
          Effect.suspend(() => {
            calls.push(`stage ${dir} ${name}`)
            there = true
            return opts.stageFails ? Effect.fail(new Error('EIO after SEED.md')) : Effect.void
          }),
        unstage: (dir: string) =>
          Effect.suspend(() => {
            calls.push(`unstage ${dir}`)
            if (opts.stuck) return Effect.fail(new Error('EACCES'))
            there = false
            return Effect.void
          }),
      },
    }
  }

  it('stages at <worktree>/<seeds>/<name>, runs, and takes it away', async () => {
    const { calls, staging: st } = staging()
    const code = await Effect.runPromise(
      tryStaged(st, `${root}/e2e/seeds`, SEED, () => Effect.sync(() => (calls.push('run'), 0))),
    )
    expect(code).toBe(0)
    expect(calls.filter((c) => !c.startsWith('exists'))).toEqual([
      `stage ${root}/e2e/seeds empty`,
      'run',
      `unstage ${at}`,
    ])
  })

  it('takes it away when the try fails', async () => {
    const { calls, staging: st } = staging()
    await expect(
      Effect.runPromise(tryStaged(st, `${root}/e2e/seeds`, SEED, () => Effect.fail(new Error('boom')))),
    ).rejects.toThrow()
    expect(calls.filter((c) => c.startsWith('unstage'))).toEqual([`unstage ${at}`])
  })

  it('takes it away when staging itself fails after writing some of it', async () => {
    const { calls, staging: st } = staging({ stageFails: true })
    await expect(Effect.runPromise(tryStaged(st, `${root}/e2e/seeds`, SEED, () => Effect.succeed(0)))).rejects.toThrow()
    expect(calls.filter((c) => c.startsWith('unstage'))).toEqual([`unstage ${at}`])
    expect(calls).not.toContain('run')
  })

  it('does not go on when the staged seed cannot be taken away: the write phase would call it the branch’s own', async () => {
    const { staging: st } = staging({ stuck: true })
    const done = Effect.runPromiseExit(tryStaged(st, `${root}/e2e/seeds`, SEED, () => Effect.succeed(1)))
    const exit = await done
    expect(exit._tag).toBe('Failure')
    // A defect, not a failure the caller turns into "could not be tried" and carries on from.
    expect(String(Cause.squash((exit as { cause: Cause.Cause<unknown> }).cause))).toContain(
      'could not remove the staged seed',
    )
    expect(Cause.hasDies((exit as { cause: Cause.Cause<unknown> }).cause)).toBe(true)
  })

  it('a seed of that name already on the branch is not staged over, not removed, and could not be tried', async () => {
    const { calls, staging: st } = staging({ present: true })
    const code = await Effect.runPromise(tryStaged(st, `${root}/e2e/seeds`, SEED, () => Effect.succeed(0)))
    expect(code).toBe(2)
    expect(calls).toEqual([`exists ${at}`])
  })

  it('realInitParts.trySeed hands verifySeed the worktree and the seeds path the staged directory sits under', async () => {
    const { calls, staging: st } = staging()
    const seen: { root: string | undefined; seeds: string; dir: string; staged: string[] }[] = []
    const verify = ((
      what: { name: string; root?: string },
      _world: unknown,
      parts: { recipe: () => Effect.Effect<any> },
    ) =>
      Effect.gen(function* () {
        const r = yield* parts.recipe()
        // What verifySeed does: `root = options.root ?? facts.root`, then `readSeeds(resolve(root, facts.seeds))`,
        // whose seed.dir is the directory `seed run` runs the seed in. The options' root is the one that counts.
        seen.push({
          root: what.root,
          seeds: r.seeds,
          dir: resolve(what.root ?? r.root, r.seeds, what.name),
          staged: calls.filter((c) => c.startsWith('stage')),
        })
        return 0
      })) as never
    const trySeed = trySeedWith(st, verify)
    const facts = { root, seeds: 'e2e/seeds', project: 'p', seedModel: undefined } as never
    const code = await Effect.runPromise(
      trySeed(SEED as never, DRAFT as never, facts, 'web', {} as never, new AbortController()) as never,
    )
    expect(code).toBe(0)
    expect(seen).toEqual([{ root, seeds: 'e2e/seeds', dir: at, staged: [`stage ${root}/e2e/seeds empty`] }])
  })

  it('the prompt no longer says the seed runs outside the repository', () => {
    const prompt = seedPrompt('web', 'SKILL', DRAFT as never, 'e2e/seeds')
    expect(prompt).not.toContain('outside the repository')
    expect(prompt).toContain('e2e/seeds/<name>/')
  })
})

describe('a draft that fails', () => {
  it('goes back with the step and the tail, and three failures are shown and nothing is written', async () => {
    const { w, run } = harness({
      starts: [failed('setup', 'npm ERR one'), failed('ready', 'refused two'), failed('ready', 'refused three')],
    })
    expect(await run()).toBe(1)
    expect(w.started).toHaveLength(MAX_TRIES)
    expect(w.asked[1]!.prompt).toContain('failed at step "setup"')
    expect(w.asked[1]!.prompt).toContain('npm ERR one')
    expect(w.asked[2]!.prompt).toContain('refused two')
    expect(w.confirms).toHaveLength(0)
    expect([...w.files.keys()]).toEqual([RECIPE_PATH_AT])
    expect(w.err.join('\n')).toContain(`no draft reached ready in ${MAX_TRIES} tries`)
    expect(w.out.join('\n')).toContain('start: node serve.js')
    expect(w.out.join('\n')).toContain('refused three')
  })

  it('a draft the recipe would refuse starts nothing and uses up a try', async () => {
    const { w, run } = harness({ drafts: [{ start: 'x', ready: 'http://h/', surprise: 1 }, DRAFT], starts: [null] })
    expect(await run()).toBe(0)
    expect(w.started).toHaveLength(1)
    expect(w.asked[1]!.prompt).toContain('failed at step "recipe"')
  })

  it('one that starts on the second try is the one written', async () => {
    const { w, run } = harness({ starts: [failed('ready', 'no answer'), null] })
    expect(await run()).toBe(0)
    expect(w.started).toHaveLength(2)
    expect(w.files.has(BACKUP)).toBe(true)
  })
})

describe('what is already there', () => {
  it('an existing environment of the same name needs a second yes that names it', async () => {
    const present = `${RECIPE}verify:\n  environments:\n    web:\n      runs-on: local\n      start: old\n      ready: http://h/\n      run: ai\n`
    const asked = harness({ recipe: present, answers: [true, true] })
    expect(await asked.run()).toBe(0)
    expect(asked.w.confirms).toHaveLength(2)
    expect(asked.w.confirms[1]).toContain('already declares verify.environments.web')

    const refused = harness({ recipe: present, answers: [true, false] })
    expect(await refused.run()).toBe(0)
    expect(refused.w.files.get(RECIPE_PATH_AT)).toBe(present)
    expect(refused.w.files.size).toBe(1)
  })

  it('a recipe changed after the draft was shown is stale: nothing but the backup is written, and the draft is printed', async () => {
    const { w, run } = harness({ changesUnder: `${RECIPE}# edited meanwhile\n` })
    expect(await run()).toBe(1)
    expect(w.err.join('\n')).toContain('the recipe changed since the draft was shown')
    expect(w.err.join('\n')).toContain(BACKUP)
    expect(w.files.get(RECIPE_PATH_AT)).toBe(`${RECIPE}# edited meanwhile\n`)
    // The files landed first and the recipe second: they are on the branch, harmless, and said so.
    expect(w.files.has(seedPath)).toBe(true)
    expect(w.err.join('\n')).toContain(`the files are on ${TARGET} and name no environment, so they are harmless`)
    expect(w.out.join('\n')).toContain('the draft, for copying')
  })

  it('an existing backup name is never replaced, and the recipe is not touched', async () => {
    const { w, run } = harness({ files: { [BACKUP]: 'older' } })
    expect(await run()).toBe(1)
    expect(w.files.get(BACKUP)).toBe('older')
    expect(w.changed).toHaveLength(0)
    expect(w.files.get(RECIPE_PATH_AT)).toBe(RECIPE)
    expect(w.err.join('\n')).toContain('a backup is never replaced')
  })

  it('an existing seed file or skill is left alone and named', async () => {
    const { w, run } = harness({ files: { [seedPath]: 'mine', [skillPath]: 'my skill' } })
    expect(await run()).toBe(0)
    expect(w.files.get(seedPath)).toBe('mine')
    expect(w.files.get(skillPath)).toBe('my skill')
    const shown = w.out.join('\n')
    expect(shown).toContain(`left alone, it exists on ${TARGET}: e2e/seeds/empty/SEED.md`)
    expect(shown).toContain(`left alone, it exists on ${TARGET}: ${SKILL_AT}`)
  })
})

describe('what stops it before anything is spent or written', () => {
  it('nobody to ask: refused before the agent is run', async () => {
    const { w, run } = harness({ refusal: 'not a terminal' })
    expect(await run()).toBe(2)
    expect(w.asked).toHaveLength(0)
    expect(w.err).toEqual(['not a terminal'])
  })

  it('a recipe that cannot be read: the draft is printed and nothing is written', async () => {
    const { w, run } = harness({ recipe: null })
    expect(await run()).toBe(2)
    expect(w.confirms).toHaveLength(0)
    expect(w.err.join('\n')).toContain('cannot read the recipe')
    expect(w.out.join('\n')).toContain('start: node serve.js')
  })

  it('the agent is given the root to read and the recipe’s limit', async () => {
    const { w, run } = harness()
    await run()
    expect(w.asked.every((a) => a.root === '/repo' && a.limits.wallMs === 60_000)).toBe(true)
  })
})

describe('what the agent answered', () => {
  it('a draft is read by the recipe’s own block, with runs-on and run supplied', () => {
    expect(parseDraft('web', DRAFT)).toMatchObject({ draft: { start: 'node serve.js', workdir: '.', timeout: '120s' } })
    expect(parseDraft('web', { start: 'x' })).toHaveProperty('refused')
    expect(parseDraft('web', 'text')).toEqual({ refused: ['the answer was not an object'] })
  })

  it('a seed is a name, relative paths and a SEED.md', () => {
    expect(parseSeed(SEED)).toEqual(SEED)
    expect(parseSeed({ ...SEED, name: 'Bad Name' })).toHaveProperty('refused')
    expect(parseSeed({ name: 'a', files: [{ path: '../x', text: '' }] })).toHaveProperty('refused')
    expect(parseSeed({ name: 'a', files: [{ path: '/x', text: '' }] })).toHaveProperty('refused')
    expect(parseSeed({ name: 'a', files: [{ path: 'notes.md', text: '' }] })).toEqual({ refused: 'no SEED.md' })
    expect(withNote(SEED.files, 'it did not take')[0]!.text).toMatch(/> Note: .* did not take/)
  })

  it('a note is appended to the body, and the seed’s commands in the frontmatter still hold', () => {
    const text = '---\nname: empty\ndescription: nothing\nrun: make\ntaken-if: curl -f http://x/\n---\nrun it\n'
    const noted = withNote([{ path: 'SEED.md', text }], 'it did not take')[0]!.text
    expect(noted).toContain('> Note:')
    expect(noted.trimEnd().split('\n').at(-1)).toMatch(/^> Note:/)
    expect(parseSeedMd('/s/empty', noted)).toMatchObject({ run: 'make', takenIf: 'curl -f http://x/' })
  })

  it('two entries for one file are refused, aliases and case included', () => {
    const f = (path: string) => ({ path, text: 'x' })
    for (const alias of ['SEED.md', './SEED.md', 'seed.md']) {
      expect(parseSeed({ name: 'a', files: [f('SEED.md'), f(alias)] })).toHaveProperty('refused')
    }
  })
})

describe('the drafting brief', () => {
  it('allows LINGTAI_ names with isolated values and forbids only forwarding the conductor’s', () => {
    const prompt = draftPrompt('web', 'SURVEY', null)
    expect(prompt).not.toContain('no name that begins LINGTAI_')
    expect(prompt).toContain('LINGTAI_HOME')
  })
})

describe('SIGTERM at a question', () => {
  it('at the landing question ends the command at 130, writes nothing and releases its claims', async () => {
    const { w, run } = harness({ abortAtConfirm: { question: 1, abort: new AbortController() } })
    expect(await run()).toBe(130)
    expect(w.confirms).toHaveLength(1)
    expect(w.err.join('\n') + w.out.join('\n')).toContain('interrupted; nothing was written')
    expect(w.changed).toEqual([])
    expect(w.files.size).toBe(1)
    expect(w.releases).toContain('verify-init')
    expect(w.releases).toHaveLength(w.claims.length)
  })

  it('at the replace question does the same', async () => {
    const present = `${RECIPE}verify:\n  environments:\n    web:\n      runs-on: local\n      start: old\n      ready: http://h/\n      run: ai\n`
    const { w, run } = harness({
      recipe: present,
      answers: [true],
      abortAtConfirm: { question: 2, abort: new AbortController() },
    })
    expect(await run()).toBe(130)
    expect(w.confirms).toHaveLength(2)
    expect(w.changed).toEqual([])
    expect(w.files.size).toBe(1)
    expect(w.releases).toContain('verify-init')
    expect(w.releases).toHaveLength(w.claims.length)
  })
})

describe('Ctrl+C', () => {
  it('during a try stops it, hands the start the signal, and writes nothing', async () => {
    const h = harness()
    const abort = new AbortController()
    let signal: AbortSignal | undefined
    const w = h.w
    const parts = {
      refusal: () => null,
      facts: () => Effect.succeed(FACTS),
      survey: () => Effect.succeed('S'),
      skillText: Effect.succeed('K'),
      exampleText: Effect.succeed('E'),
      agent: () => Effect.succeed(answer(DRAFT)),
      startEnvironment: ((_spec: unknown, o: { signal?: AbortSignal }) =>
        Effect.sync(() => {
          signal = o.signal
          abort.abort()
          return Effect.fail(failed('ready', 'killed'))
        }).pipe(Effect.flatten)) as unknown as InitParts['startEnvironment'],
      abort,
    } as unknown as InitParts
    const code = await Effect.runPromise(
      verifyInit(
        { project: null, name: 'web' },
        { log: (l) => void w.out.push(l), err: (l) => void w.err.push(l) },
        parts,
        h.branch,
      ),
    )
    expect(code).toBe(130)
    expect(signal).toBe(abort.signal)
    expect(w.files.size).toBe(1)
  })

  it('during the seed drafting runs no seed, hands the turn the signal, and writes nothing', async () => {
    const abort = new AbortController()
    const h = harness()
    const asked: AgentAsk[] = []
    let tried = 0
    const parts = {
      refusal: () => null,
      facts: () => Effect.succeed(FACTS),
      survey: () => Effect.succeed('S'),
      skillText: Effect.succeed('K'),
      exampleText: Effect.succeed('E'),
      agent: (ask: AgentAsk) =>
        Effect.sync(() => {
          asked.push(ask)
          if (ask.runId.endsWith('-seed')) abort.abort()
          return answer(ask.runId.endsWith('-seed') ? SEED : DRAFT)
        }),
      startEnvironment: ((_spec: unknown) =>
        Effect.succeed({
          base: 'http://127.0.0.1:4000',
          dir: '/run',
          ports: {},
          processEnv: {},
          cwd: '/repo',
          reset: null,
        })) as unknown as InitParts['startEnvironment'],
      trySeed: () => Effect.sync(() => void tried++).pipe(Effect.as(0)),
      abort,
    } as unknown as InitParts
    const code = await Effect.runPromise(
      verifyInit(
        { project: null, name: 'web' },
        { log: (l) => void h.w.out.push(l), err: (l) => void h.w.err.push(l) },
        parts,
        h.branch,
      ),
    )
    expect(code).toBe(130)
    expect(tried).toBe(0)
    expect(asked.every((a) => a.signal === abort.signal)).toBe(true)
    expect(h.w.files.size).toBe(1)
  })
})

const pushes = (w: World) => w.gits.filter((g) => g.args[0] === 'push')
const commits = (w: World) => w.gits.filter((g) => g.args[0] === 'commit')
const adds = (w: World) => w.gits.filter((g) => g.args[0] === 'add')

describe('the files land on the landing branch (#1818)', () => {
  it('on yes: one forced add of exactly the created paths, one commit, a push with the lease, in the worktree', async () => {
    const { w, run } = harness()
    expect(await run()).toBe(0)
    expect(adds(w)).toHaveLength(1)
    expect(adds(w)[0]!.args).toEqual(['add', '-f', '--', 'e2e/seeds/empty/SEED.md', SKILL_AT, 'e2e/example.md'])
    expect(adds(w)[0]!.where).toEqual({ cwd: '/repo' })
    expect(commits(w)).toHaveLength(1)
    expect(commits(w)[0]!.args.at(-1)).toBe(
      `verify: web's example seed empty, the write-seed skill and the cases example`,
    )
    expect(commits(w)[0]!.where).toEqual({ cwd: '/repo' })
    expect(pushes(w)).toHaveLength(1)
    expect(pushes(w)[0]!.args).toEqual([
      'push',
      'origin',
      `HEAD:refs/heads/${TARGET}`,
      `--force-with-lease=refs/heads/${TARGET}:${CUT}`,
    ])
    expect(pushes(w)[0]!.where).toEqual({ cwd: '/repo', remote: true })
    // Nothing is ever added with -A, and no git runs without a cwd that is the worktree except the mirror's own.
    expect(w.gits.some((g) => g.args.includes('-A'))).toBe(false)
    expect(w.out.join('\n')).toContain(`landed on ${TARGET} at ${LANDED.slice(0, 12)}; your checkout was not touched`)
    expect(w.out.join('\n')).toContain('the agent read lingtai-base as pushed')
    expect(w.removed).toEqual(['/repo'])
  })

  it('the files land first and the recipe second', async () => {
    const { w, run } = harness()
    await run()
    expect(w.order.slice(-2)).toEqual(['push', 'changeRecipe'])
  })

  it('a refused push writes no recipe and says the backup stays', async () => {
    const { w, run } = harness({ push: no(1, 'rejected: stale info') })
    expect(await run()).toBe(2)
    expect(w.order).not.toContain('changeRecipe')
    expect(w.changed).toHaveLength(0)
    expect(w.files.get(RECIPE_PATH_AT)).toBe(RECIPE)
    expect(w.files.has(BACKUP)).toBe(true)
    expect(w.err.join('\n')).toContain(`${TARGET} could not be pushed: rejected: stale info`)
    expect(w.err.join('\n')).toContain(`the backup ${BACKUP} stays`)
    expect(w.removed).toEqual(['/repo'])
  })

  it('a landing branch that moved during the run is named, nothing is pushed and the recipe is untouched', async () => {
    const { w, run } = harness({ remote: 'a1b2c3d4e5f60000' })
    expect(await run()).toBe(2)
    expect(pushes(w)).toHaveLength(0)
    expect(w.changed).toHaveLength(0)
    expect(w.err.join('\n')).toContain(`${TARGET} moved to a1b2c3d4e5f6`)
    expect(w.err.join('\n')).toContain('run it again')
  })

  it('every file already on the branch: nothing to commit or push, and the recipe is still written', async () => {
    const { w, run } = harness({
      files: { [seedPath]: 'mine', [skillPath]: 'my skill', '/repo/e2e/example.md': 'MINE' },
    })
    expect(await run()).toBe(0)
    expect(commits(w)).toHaveLength(0)
    expect(pushes(w)).toHaveLength(0)
    expect(w.out.join('\n')).toContain(`nothing to land: every file is already on ${TARGET}`)
    expect(w.changed).toHaveLength(1)
  })

  it('the rest land when one file is already there', async () => {
    const { w, run } = harness({ files: { [skillPath]: 'my skill' } })
    expect(await run()).toBe(0)
    expect(adds(w)[0]!.args.slice(3)).toEqual(['e2e/seeds/empty/SEED.md', 'e2e/example.md'])
  })

  it('no: nothing is committed, pushed or written, and the worktree is removed', async () => {
    const { w, run } = harness({ answers: [false] })
    expect(await run()).toBe(0)
    expect(commits(w)).toHaveLength(0)
    expect(adds(w)).toHaveLength(0)
    expect(pushes(w)).toHaveLength(0)
    expect(w.order).not.toContain('changeRecipe')
    expect(w.removed).toEqual(['/repo'])
    expect(w.confirms[0]).toContain(`land the files on ${TARGET}`)
  })

  it('Ctrl+C before the yes: nothing is committed or pushed and the worktree is removed', async () => {
    const abort = new AbortController()
    const { w, run } = harness({ abortDuringPush: abort })
    // Pressed before anyone is asked: the worktree is cut and the finalizer removes it.
    abort.abort()
    expect(await run()).toBe(130)
    expect(commits(w)).toHaveLength(0)
    expect(pushes(w)).toHaveLength(0)
    expect(w.order).not.toContain('changeRecipe')
    expect(w.removed).toEqual(['/repo'])
  })

  it('Ctrl+C during the push reads the branch again and says which happened', async () => {
    const { w, run } = harness({ abortDuringPush: new AbortController() })
    expect(await run()).toBe(130)
    expect(w.order).not.toContain('changeRecipe')
    expect(w.out.join('\n')).toContain(
      `the files were pushed to ${TARGET} at ${LANDED.slice(0, 12)} and the recipe was not written`,
    )
    expect(w.removed).toEqual(['/repo'])
  })
})

describe('what stops it before anything is spent (#1818)', () => {
  const spentNothing = (w: World) => {
    expect(w.asked).toHaveLength(0)
    expect(w.started).toHaveLength(0)
    expect(commits(w)).toHaveLength(0)
    expect(pushes(w)).toHaveLength(0)
    expect(w.changed).toHaveLength(0)
  }

  it('a missing landing branch is refused by name, and the worktree is not left', async () => {
    const { w, run } = harness({ noTarget: true })
    expect(await run()).toBe(2)
    expect(w.err.join('\n')).toContain(`cannot read ${TARGET}`)
    expect(w.err.join('\n')).toContain('nothing was written')
    spentNothing(w)
  })

  it('a landing branch checked out in the project’s own checkout is refused with seed merge’s sentence', async () => {
    const { w, run } = harness({ checkedOut: '/home/me/shop' })
    expect(await run()).toBe(2)
    expect(w.err).toContain(
      `${TARGET} is checked out at /home/me/shop, so a push to it would be refused — nothing was written`,
    )
    spentNothing(w)
  })

  it('a second verify init for the project is refused by name', async () => {
    const { w, run } = harness({ held: ['verify-init'] })
    expect(await run()).toBe(2)
    expect(w.err.join('\n')).toContain(
      'another `verify init` for o is running (running: lingtai pid 4242 on testhost) — nothing was done',
    )
    spentNothing(w)
    expect(w.removed).toEqual([])
  })

  it('a holder that did not name itself is said so', async () => {
    const { w, run } = harness({ held: ['verify-init'], holder: null })
    expect(await run()).toBe(2)
    expect(w.err.join('\n')).toContain('held by a process that did not name itself')
  })

  it('prepare runs once, before the first draft turn', async () => {
    const { w, run } = harness({ starts: [failed('ready', 'x'), null] })
    await run()
    expect(w.prepared).toHaveLength(1)
    expect(w.order[0]).toBe('prepare')
    expect(w.order.indexOf('prepare')).toBeLessThan(w.order.indexOf('draft'))
  })

  it('a prepare that fails spends nothing and is not a try', async () => {
    const { w, run } = harness({ prepareFails: 'pnpm install failed' })
    expect(await run()).toBe(2)
    expect(w.err.join('\n')).toContain('the worktree could not be made ready')
    expect(w.err.join('\n')).toContain('nothing was written')
    spentNothing(w)
    expect(w.removed).toEqual(['/repo'])
  })

  it('the checkout is never the root the agent reads', async () => {
    const { w, run } = harness()
    await run()
    expect(w.asked.every((a) => a.root === '/repo')).toBe(true)
    expect(w.claims[0]).toBe('verify-init')
    expect(w.claims.some((c) => c.startsWith('verify-init.'))).toBe(true)
  })
})

describe('the landing branch is read before anything is written to it (#1818)', () => {
  const allThere = { [seedPath]: 'mine', [skillPath]: 'my skill', '/repo/e2e/example.md': 'MINE' }

  it('every file in the worktree but the branch moved: refused, no recipe, no claim that the branch has them', async () => {
    const { w, run } = harness({ files: allThere, remote: 'a1b2c3d4e5f60000' })
    expect(await run()).toBe(2)
    expect(w.changed).toHaveLength(0)
    expect(w.files.get(RECIPE_PATH_AT)).toBe(RECIPE)
    expect(w.err.join('\n')).toContain(`${TARGET} moved to a1b2c3d4e5f6`)
    expect(w.out.join('\n')).not.toContain('already had every file')
  })

  it('Ctrl+C while the read before the push is pending: nothing is pushed', async () => {
    const abort = new AbortController()
    const { w, run } = harness({ abortDuringRead: abort })
    expect(await run()).toBe(130)
    expect(pushes(w)).toHaveLength(0)
    expect(w.changed).toHaveLength(0)
    expect(w.out.join('\n')).toContain('interrupted; nothing was pushed')
  })

  it('Ctrl+C while the read of the commit just made is pending: nothing is pushed', async () => {
    const { w, run } = harness({ abortDuringHead: new AbortController() })
    expect(await run()).toBe(130)
    expect(pushes(w)).toHaveLength(0)
    expect(w.changed).toHaveLength(0)
    expect(w.out.join('\n')).toContain('interrupted; nothing was pushed')
  })

  it('Ctrl+C on the read when every file is already there: the recipe is not written', async () => {
    const { w, run } = harness({ files: allThere, abortDuringRead: new AbortController() })
    expect(await run()).toBe(130)
    expect(w.changed).toHaveLength(0)
  })

  it('a descendant pushed after our push does not make the push undone', async () => {
    const { w, run } = harness({ abortDuringPush: new AbortController(), remoteAfterPush: 'dec0de00000000001111' })
    expect(await run()).toBe(130)
    const said = w.out.join('\n')
    expect(said).toContain(`the files were pushed to ${TARGET} at ${LANDED.slice(0, 12)}`)
    expect(said).toContain('moved on to dec0de000000')
    expect(said).not.toContain('nothing was pushed')
  })
})
