/**
 * `lingtai verify init` (#1706) over a scripted agent, a fake environment, a Map of files whose exclusive create
 * refuses what is already there, and a `changeRecipe` that answers `stale` when the text it holds is not `expected`:
 * what is printed, what is asked, and what is written and in what order.
 */
import { RECIPE_PATH, resolveRecipe, verifyOf } from '@lingtai/recipe'
import { parseSeedMd } from '@lingtai/verify'
import { EnvironmentFailed } from '@lingtai/verify/environment'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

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
const FACTS: InitFacts = {
  project: 'o',
  root: '/repo',
  recipePath: RECIPE_PATH_AT,
  seeds: 'e2e/seeds',
  example: 'e2e/example.md',
  seedModel: 'haiku',
  limits: { wallMs: 60_000 },
}
const DRAFT = { start: 'node serve.js', ports: { web: 'free' }, ready: 'http://127.0.0.1:{port:web}/' }
const SEED = {
  name: 'empty',
  files: [{ path: 'SEED.md', text: '---\nname: empty\ndescription: nothing\n---\nrun it\n' }],
}
const ISO = '2026-12-07T10:00:00.000Z'
const BACKUP = `${RECIPE_PATH_AT}.${ISO}.bak`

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
}

const harness = (
  over: {
    drafts?: unknown[]
    /** One entry per start: null starts, a failure fails. */
    starts?: (EnvironmentFailed | null)[]
    seed?: unknown
    seedCode?: number
    answers?: boolean[]
    recipe?: string | null
    files?: Record<string, string>
    /** The recipe changes under the person's hands between the read and the write. */
    changesUnder?: string
    refusal?: string | null
    example?: string
    exampleText?: Effect.Effect<string, unknown>
  } = {},
) => {
  const w: World = { out: [], err: [], asked: [], confirms: [], started: [], files: new Map(), changed: [] }
  const recipe = over.recipe === undefined ? RECIPE : over.recipe
  if (recipe !== null) w.files.set(RECIPE_PATH_AT, recipe)
  for (const [p, t] of Object.entries(over.files ?? {})) w.files.set(p, t)
  const drafts = [...(over.drafts ?? [DRAFT])]
  const starts = [...(over.starts ?? [null])]
  const answers = [...(over.answers ?? [true])]
  const parts: InitParts = {
    refusal: () => (over.refusal === undefined ? null : over.refusal),
    facts: () => Effect.succeed(over.example === undefined ? FACTS : { ...FACTS, example: over.example }),
    survey: () => Effect.succeed('SURVEY'),
    skillText: Effect.succeed('THE SKILL'),
    exampleText: over.exampleText ?? Effect.succeed('THE EXAMPLE'),
    agent: (ask) =>
      Effect.sync(() => {
        w.asked.push(ask)
        if (ask.runId.endsWith('-seed')) return answer(over.seed === undefined ? SEED : over.seed)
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
    trySeed: () => Effect.succeed(over.seedCode ?? 0),
    readRecipe: (path) => Effect.succeed(w.files.get(path) ?? null),
    confirm: (message) =>
      Effect.sync(() => {
        w.confirms.push(message)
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
        w.changed.push(input)
        const held = w.files.get(RECIPE_PATH_AT)
        if (held !== input.expected) return { ok: false, reason: 'stale', message: 'changed on disk since' } as const
        w.files.set(RECIPE_PATH_AT, input.text)
        return { ok: true } as const
      }),
    now: () => ISO,
  }
  const run = (name = 'web') =>
    Effect.runPromise(
      verifyInit({ project: null, name }, { log: (l) => void w.out.push(l), err: (l) => void w.err.push(l) }, parts),
    )
  return { w, run }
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
    expect(w.out).toContain('left alone, it exists: /repo/e2e/example.md')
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
    expect(shown).toContain('✓ seed empty took')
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
    expect(shown).toContain('commit them yourself')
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

  it('a seed that did not take is written with the note in its body at creation', async () => {
    const { w, run } = harness({ seedCode: 1 })
    await run()
    expect(w.out.join('\n')).toContain('✗ seed empty did not take')
    expect(w.files.get(seedPath)).toContain('> Note: `lingtai verify init` tried this seed and it did not take')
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
    expect(w.files.has(seedPath)).toBe(false)
    expect(w.files.has(skillPath)).toBe(false)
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
    expect(shown).toContain(`left alone, it exists: ${seedPath}`)
    expect(shown).toContain(`left alone, it exists: ${skillPath}`)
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

  it('a note keeps the seed’s own taken-if the last line, so the check still holds', () => {
    const text = '---\nname: empty\ndescription: nothing\n---\nrun it\n\ntaken-if: curl -f http://x/\n'
    const noted = withNote([{ path: 'SEED.md', text }], 'it did not take')[0]!.text
    expect(noted).toContain('> Note:')
    expect(parseSeedMd('/s/empty', noted)).toMatchObject({ taken: { kind: 'if', command: 'curl -f http://x/' } })
    const when = withNote(
      [{ path: 'SEED.md', text: text.replace('taken-if: curl -f http://x/', 'taken-when: a page') }],
      'x',
    )
    expect(parseSeedMd('/s/empty', when[0]!.text)).toMatchObject({ taken: { kind: 'when' } })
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
      ),
    )
    expect(code).toBe(130)
    expect(tried).toBe(0)
    expect(asked.every((a) => a.signal === abort.signal)).toBe(true)
    expect(h.w.files.size).toBe(1)
  })
})
