import {
  AgentUnresolvedError,
  LIMIT_DEFAULTS,
  MachineConfigInvalidError,
  RecipeInvalidError,
  RecipeMissingError,
  resolveSource,
  writtenAgent,
} from '@lingtai/recipe'
import { skipSandboxHost } from '@lingtai/recipe/test/sandbox-host'
/**
 * The recipe from this machine (0046 §3, #180). No filesystem: the reader is
 * a map from path to text, and the home is a name.
 */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { machinePath, recipePath, resolveLocalRecipeEffect } from '../src/index.ts'

const HOME = '/home/me/.lingtai'

const RECIPE = `
version: 2
branch:
  main: main
source:
  kinds: [bug]
env:
  plantAt: .env.local
steps:
  proposed:
    - name: build
      run: pnpm test
`

const files =
  (entries: Record<string, string>) =>
  async (path: string): Promise<string | null> =>
    entries[path] ?? null

const signed =
  (...ids: ('claude-code' | 'codex')[]) =>
  async () =>
    ids

const withMachine = (machine: string | undefined, signedIn = signed('claude-code')) => ({
  home: HOME,
  ...skipSandboxHost,
  signedIn,
  read: files({
    [recipePath('app', HOME)]: RECIPE,
    ...(machine === undefined ? {} : { [machinePath(HOME)]: machine }),
  }),
})

const withRecipe = (text: string, signedIn = signed('claude-code'), machine?: string) => ({
  home: HOME,
  ...skipSandboxHost,
  signedIn,
  read: files({
    [recipePath('app', HOME)]: text,
    ...(machine === undefined ? {} : { [machinePath(HOME)]: machine }),
  }),
})

/** The sentence a machine file's `runtime:` or `projects:` is refused with (`#372`). */
const MOVED = new RegExp(
  `how a project's work is run is not configured in the machine file.*${recipePath('app', HOME)}`,
)

describe('resolveLocalRecipe', () => {
  it('reads ~/.lingtai/<project>/recipe.yml, with no request', async () => {
    const resolved = await Effect.runPromise(resolveLocalRecipeEffect('app', withMachine(undefined)))
    expect(recipePath('app', HOME)).toBe(`${HOME}/app/recipe.yml`)
    expect(resolved.recipe.steps.proposed.map((a) => a.name)).toEqual(['build'])
    expect(resolved.ref).toBe('main')
    expect(resolved.provenance?.['steps']).toBe(
      `claim 0, admit 0, prepared 0, design 0, implement 0, build 0, review 0, proposed 1, merge 0, end 0 ← ${HOME}/app/recipe.yml`,
    )
    expect(resolved.provenance?.['branch.main']).toBe(`main ← ${HOME}/app/recipe.yml`)
  })

  /**
   * **A schema default is not this file, and provenance may not say it is.**
   * `source.backoff` and every number in `runtime.budget` have one, so the
   * resolved recipe reads `1h` and `attempts 5` whether the file mentions them
   * or not — while the `←` half is read as *where to look*, by `lingtai
   * doctor` and by the board's recipe page (#218). A reader sent to
   * `recipe.yml` for a `budget:` block that is not in it concludes the tool is
   * reading some other file.
   */
  it('names a default as a default, and this file only for what this file carries', async () => {
    const silent = await Effect.runPromise(resolveLocalRecipeEffect('app', withMachine(undefined)))
    expect(silent.provenance?.['source.backoff']).toBe('1h ← default')
    expect(silent.provenance?.['runtime.budget.attempts']).toBe('5 ← default')
    // `discuss:` is a recipe that names no discussion — the row exists and
    // says `default`, not nothing (#243).
    expect(silent.provenance?.['discuss.agent']).toBe('first usable of claude-code, codex, copilot ← default')
    expect(silent.provenance?.['discuss.limits.turns']).toBe('40 ← default')

    const spoken = await Effect.runPromise(
      resolveLocalRecipeEffect('app', {
        home: HOME,
        ...skipSandboxHost,
        signedIn: signed('claude-code'),
        read: files({
          [recipePath('app', HOME)]: `${RECIPE.replace('  kinds: [bug]', '  kinds: [bug]\n  backoff: 30m')}
runtime:
  budget: { attempts: 9 }
discuss:
  limits: { turns: 7 }
`,
        }),
      }),
    )
    expect(spoken.provenance?.['source.backoff']).toBe(`30m ← ${HOME}/app/recipe.yml`)
    // Per field, as `runtime.limits` is: the three numbers beside `attempts`
    // are still the schema's, and saying otherwise is the same falsehood.
    expect(spoken.provenance?.['runtime.budget.attempts']).toBe(`9 ← ${HOME}/app/recipe.yml`)
    expect(spoken.provenance?.['runtime.budget.diff']).toBe('400000 ← default')
    // Same rule for `discuss.limits`: a file that names `turns` only is silent
    // about `wall`, and provenance may not say otherwise.
    expect(spoken.provenance?.['discuss.limits.turns']).toBe(`7 ← ${HOME}/app/recipe.yml`)
    expect(spoken.provenance?.['discuss.limits.wall']).toBe('5m ← default')
  })

  /**
   * **And the same is true of every other key with a default**, which is three
   * more: `source.exclude`, `env.required` and `gates`. The last is the one
   * that matters — it is what holds a run — and it is also the only key here
   * with a *third* origin, because `extends:` is a line about gates that never
   * names one. A reader asking where the `proposed: build` gate came from
   * opens `recipe.yml`, finds no `gates:` block, and has nowhere else to look
   * unless provenance says the preset (#218).
   */
  it('names the preset for what the preset decided, and never this file', async () => {
    const bare = `
version: 2
branch: { main: main }
source: { kinds: [bug] }
env: { plantAt: .env.local }
`
    const read = (recipe: string) => ({
      home: HOME,
      ...skipSandboxHost,
      signedIn: signed('claude-code'),
      read: files({ [recipePath('app', HOME)]: recipe }),
    })

    const extended = await Effect.runPromise(resolveLocalRecipeEffect('app', read(`${bare}extends: pnpm-workspace\n`)))
    expect(extended.provenance?.['steps']).toBe(
      'claim 0, admit 0, prepared 1, design 0, implement 0, build 1, review 0, proposed 0, merge 0, end 0 ← preset pnpm-workspace',
    )
    // The preset has no `source` and no `env`, so these two are the schema's
    // in both recipes — naming a file for either sends a reader to open it.
    expect(extended.provenance?.['source.exclude']).toBe('(none) ← default')
    expect(extended.provenance?.['env.required']).toBe('(none) ← default')

    // Without one, ten empty steps nobody wrote down — a default, and this
    // file is the one place the answer is not.
    const alone = await Effect.runPromise(resolveLocalRecipeEffect('app', read(bare)))
    expect(alone.provenance?.['steps']).toBe(
      'claim 0, admit 0, prepared 0, design 0, implement 0, build 0, review 0, proposed 0, merge 0, end 0 ← default',
    )

    // **And a `gates:` with its block commented out is this file saying
    // nothing**, which is what `applyPreset`'s `??` makes of it: `null ??
    // preset.gates` is the preset's, so the run gets `build: build` and a
    // reader who commented the block out and is asking why must be sent to the
    // preset. A key present and empty used to read as a key this file carried.
    const emptied = await Effect.runPromise(
      resolveLocalRecipeEffect('app', read(`${bare}extends: pnpm-workspace\nsteps:\n`)),
    )
    expect(emptied.recipe.steps.build).toHaveLength(1)
    expect(emptied.provenance?.['steps']).toBe(
      'claim 0, admit 0, prepared 1, design 0, implement 0, build 1, review 0, proposed 0, merge 0, end 0 ← preset pnpm-workspace',
    )

    // And a file that carries them says so, in all three.
    const own = await Effect.runPromise(
      resolveLocalRecipeEffect(
        'app',
        read(`
version: 2
extends: pnpm-workspace
branch: { main: main }
source: { kinds: [bug], exclude: [blocked] }
env: { plantAt: .env.local, required: [DATABASE_URL] }
steps:
  proposed:
    - { name: build, run: pnpm test }
`),
      ),
    )
    const file = `${HOME}/app/recipe.yml`
    // The file's gates replace the preset's whole, which is `applyPreset`'s
    // rule — so the one line names the file and not both.
    expect(own.provenance?.['steps']).toBe(
      `claim 0, admit 0, prepared 0, design 0, implement 0, build 0, review 0, proposed 1, merge 0, end 0 ← ${file}`,
    )
    expect(own.provenance?.['source.exclude']).toBe(`blocked ← ${file}`)
    expect(own.provenance?.['env.required']).toBe(`DATABASE_URL ← ${file}`)
  })

  it('refuses a missing recipe by its path', async () => {
    const options = { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read: files({}) }
    await expect(Effect.runPromise(resolveLocalRecipeEffect('app', options))).rejects.toThrow(RecipeMissingError)
    await expect(Effect.runPromise(resolveLocalRecipeEffect('app', options))).rejects.toThrow(`${HOME}/app/recipe.yml`)
  })

  /** Which runtime runs a step the recipe leaves open — the recipe's since `#372`. */
  describe('runtime.agent', () => {
    it('is the one the recipe names, even with two signed in', async () => {
      const resolved = await Effect.runPromise(
        resolveLocalRecipeEffect(
          'app',
          withRecipe(`${RECIPE}runtime:\n  agent: codex\n`, signed('claude-code', 'codex')),
        ),
      )
      expect(resolved.recipe.runtime.agent).toBe('codex')
      expect(resolved.provenance?.['runtime.agent']).toBe(`codex ← ${recipePath('app', HOME)}`)
    })

    it('is the only one signed in, when nothing names one — and says it was detected', async () => {
      const resolved = await Effect.runPromise(resolveLocalRecipeEffect('app', withMachine(undefined, signed('codex'))))
      expect(resolved.recipe.runtime.agent).toBe('codex')
      expect(resolved.provenance?.['runtime.agent']).toContain('detected')
    })

    it('is asked for, never picked, when more than one is signed in — and the recipe is where to write it', async () => {
      const resolving = Effect.runPromise(
        resolveLocalRecipeEffect('app', withMachine(undefined, signed('claude-code', 'codex'))),
      )
      await expect(resolving).rejects.toThrow(AgentUnresolvedError)
      await expect(
        Effect.runPromise(resolveLocalRecipeEffect('app', withMachine(undefined, signed('claude-code', 'codex')))),
      ).rejects.toThrow(
        new RegExp(`claude-code and codex are all signed in.*which one should run.*in ${recipePath('app', HOME)}`),
      )
    })

    it('refuses by name when none is signed in', async () => {
      await expect(
        Effect.runPromise(resolveLocalRecipeEffect('app', withMachine(undefined, signed()))),
      ).rejects.toThrow(/no agent runtime is signed in/)
    })

    it('does not ask what is signed in when the recipe names one', async () => {
      let asked = false
      await Effect.runPromise(
        resolveLocalRecipeEffect(
          'app',
          withRecipe(`${RECIPE}runtime:\n  agent: claude-code\n`, async () => {
            asked = true
            return []
          }),
        ),
      )
      expect(asked).toBe(false)
    })

    /** A typo is the schema's to refuse by path — never replaced by what is signed in. */
    it('refuses one that is not a runtime, rather than detecting over it', async () => {
      await expect(
        Effect.runPromise(
          resolveLocalRecipeEffect('app', withRecipe(`${RECIPE}runtime:\n  agent: claud\n`, signed('claude-code'))),
        ),
      ).rejects.toThrow(/runtime\.agent/)
    })

    /** `lingtai add` and `lingtai doctor` print these rows — each step's runtime off the recipe alone. */
    it("says each step's runtime and where it was written", async () => {
      const withReview = RECIPE.replace(
        'steps:\n',
        'steps:\n  review:\n    - name: cold\n      agent: codex\n      prompt: review\n',
      )
      const resolved = await Effect.runPromise(
        resolveLocalRecipeEffect('app', withRecipe(`${withReview}runtime:\n  agent: claude-code\n`)),
      )
      expect(resolved.provenance?.['steps.review.agent']).toBe(`codex ← ${recipePath('app', HOME)}`)
      expect(resolved.provenance?.['steps.implement.agent']).toBe('claude-code ← runtime.agent')
      expect(resolved.provenance).not.toHaveProperty('steps.proposed.agent')
    })

    it('is refused in the machine file by name, machine-wide and per project', async () => {
      await expect(
        Effect.runPromise(resolveLocalRecipeEffect('app', withMachine('runtime:\n  agent: codex\n'))),
      ).rejects.toThrow(MOVED)
      await expect(
        Effect.runPromise(
          resolveLocalRecipeEffect('app', withMachine('projects:\n  app:\n    runtime:\n      agent: codex\n')),
        ),
      ).rejects.toThrow(/projects\.app: how a project's work is run/)
    })
  })

  /** What a pass may spend — the recipe's own since `#375`. */
  describe('runtime.limits', () => {
    it('comes from the recipe, key by key, and each says where from', async () => {
      const read = files({
        [recipePath('app', HOME)]: `${RECIPE}runtime:\n  limits:\n    attempt:\n      refusalFixes: 3\n`,
      })
      const resolved = await Effect.runPromise(
        resolveLocalRecipeEffect('app', { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read }),
      )
      expect(resolved.recipe.runtime.limits).toEqual({
        ...LIMIT_DEFAULTS,
        attempt: { ...LIMIT_DEFAULTS.attempt, refusalFixes: 3 },
      })
      expect(resolved.provenance?.['runtime.limits.attempt.refusalFixes']).toBe(`3 ← ${recipePath('app', HOME)}`)
      expect(resolved.provenance?.['runtime.limits.run.turns']).toBe(`${LIMIT_DEFAULTS.run.turns} ← default`)
      expect(resolved.provenance?.['runtime.limits.run.usd']).toBe('(none) ← default')
    })

    it('changes the hash, because a run under other limits is another run', async () => {
      const a = await Effect.runPromise(resolveLocalRecipeEffect('app', withMachine(undefined)))
      const b = await Effect.runPromise(
        resolveLocalRecipeEffect('app', {
          home: HOME,
          ...skipSandboxHost,
          signedIn: signed('claude-code'),
          read: files({ [recipePath('app', HOME)]: `${RECIPE}runtime:\n  limits:\n    run:\n      turns: 10\n` }),
        }),
      )
      expect(a.configHash).not.toBe(b.configHash)
    })

    /**
     * **`wall` is a duration, and this file is the one that has to say so.**
     * `wall: "90"` — the unit forgotten — is refused where the field is
     * written, `Recipe`'s own schema, naming the recipe's path rather than
     * throwing later out of whatever read the resolved value (#218).
     */
    it('refuses a wall that is not a duration, by its key and in this file', async () => {
      const read = files({
        [recipePath('app', HOME)]: `${RECIPE}runtime:\n  limits: { run: { wall: "90" } }\n`,
      })
      const resolving = Effect.runPromise(
        resolveLocalRecipeEffect('app', { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read }),
      )
      await expect(resolving).rejects.toThrow(RecipeInvalidError)
      await expect(
        Effect.runPromise(
          resolveLocalRecipeEffect('app', { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read }),
        ),
      ).rejects.toThrow(/runtime\.limits\.run\.wall: must be a positive duration/)
    })

    /** Strict, as `DISPATCH.limits` already is — a typo is refused, not silently defaulted (`#371`). */
    it('refuses an unknown key under runtime.limits, rather than dropping it and reading as default', async () => {
      const read = files({
        [recipePath('app', HOME)]: `${RECIPE}runtime:\n  limits: { turn: 7 }\n`,
      })
      await expect(
        Effect.runPromise(
          resolveLocalRecipeEffect('app', { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read }),
        ),
      ).rejects.toThrow(/runtime\.limits: Unrecognized key: "turn"/)
    })

    it('is refused in the machine file by name, machine-wide and per project — nothing applied', async () => {
      await expect(
        Effect.runPromise(resolveLocalRecipeEffect('app', withMachine('runtime:\n  limits:\n    rounds: 3\n'))),
      ).rejects.toThrow(MOVED)
      await expect(
        Effect.runPromise(
          resolveLocalRecipeEffect(
            'app',
            withMachine('projects:\n  app:\n    runtime:\n      limits:\n        wall: 1h\n'),
          ),
        ),
      ).rejects.toThrow(/projects\.app: how a project's work is run/)
    })
  })

  /** Whose tickets this project takes (0046 §2, #181) — the recipe's since `#373`. */
  const withAssignee = (body: string) => RECIPE.replace('  kinds: [bug]\n', `  kinds: [bug]\n  assignee:\n${body}`)

  describe('source.assignee', () => {
    it('is absent when neither file says anything — `both`, and the hash is unchanged', async () => {
      const resolved = await Effect.runPromise(resolveLocalRecipeEffect('app', withMachine(undefined)))
      expect(resolved.recipe.source).not.toHaveProperty('assignee')
      expect(resolved.provenance?.['source.assignee.take']).toBe('all ← default')
      expect(resolved.provenance?.['source.assignee.login']).toBe('(none) ← default')

      // Built by hand with the same `agent`/`limits` merge and no `assignee`
      // key at all — `.optional()`, never `.default({})` (0104 §6). A resolve
      // that started writing the key in, even an empty one, would hash
      // differently from this.
      const byHand = resolveSource(RECIPE, 'main', recipePath('app', HOME), (raw) => {
        raw['runtime'] = { agent: 'claude-code', limits: { ...LIMIT_DEFAULTS } }
        return []
      })
      expect(resolved.configHash).toBe(byHand.configHash)
    })

    it("takes the recipe's v1 spelling, both halves named back to the recipe", async () => {
      const read = files({
        [recipePath('app', HOME)]: withAssignee(`    login: alice\n    take: mine\n`),
      })
      const resolved = await Effect.runPromise(
        resolveLocalRecipeEffect('app', { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read }),
      )
      expect(resolved.recipe.source.assignee).toEqual({ login: 'alice', take: 'mine' })
      expect(resolved.provenance?.['source.assignee.login']).toBe(`alice ← ${recipePath('app', HOME)}`)
      expect(resolved.provenance?.['source.assignee.take']).toBe(`mine ← ${recipePath('app', HOME)}`)
    })

    it('defaults `take` to both when only a login is named', async () => {
      const read = files({
        [recipePath('app', HOME)]: withAssignee(`    login: alice\n`),
      })
      const resolved = await Effect.runPromise(
        resolveLocalRecipeEffect('app', { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read }),
      )
      expect(resolved.recipe.source.assignee).toEqual({ login: 'alice', take: 'all' })
      expect(resolved.provenance?.['source.assignee.take']).toBe('all ← default')
      expect(resolved.provenance?.['source.assignee.login']).toBe(`alice ← ${recipePath('app', HOME)}`)
    })

    it("refuses `mine` with no login, naming the recipe's path and not the machine file's", async () => {
      const read = files({
        [recipePath('app', HOME)]: withAssignee(`    take: mine\n`),
      })
      try {
        await Effect.runPromise(
          resolveLocalRecipeEffect('app', { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read }),
        )
        expect.unreachable()
      } catch (err) {
        expect(err).toBeInstanceOf(RecipeInvalidError)
        expect(String(err)).toContain(recipePath('app', HOME))
        expect(String(err)).toMatch(/source\.assignee\.login: take: mine needs a login/)
        expect(String(err)).not.toContain('config.yml')
      }
    })

    it('a `claim` `queue:` is the source for both halves, over the v1 spelling', async () => {
      const withClaim = RECIPE.replace(
        'steps:\n  proposed:',
        'steps:\n  claim:\n    - name: pick\n      queue:\n        kinds: [bug]\n        exclude: []\n        backoff: 1h\n        assignee:\n          take: unassigned\n  proposed:',
      )
      const read = files({ [recipePath('app', HOME)]: withClaim })
      const resolved = await Effect.runPromise(
        resolveLocalRecipeEffect('app', { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read }),
      )
      expect(resolved.provenance?.['source.assignee.take']).toBe(`unassigned ← ${recipePath('app', HOME)}`)
      expect(resolved.provenance?.['source.assignee.login']).toBe(`(none) ← ${recipePath('app', HOME)}`)
    })

    it('is refused in the machine file by name, machine-wide and per project', async () => {
      await expect(
        Effect.runPromise(resolveLocalRecipeEffect('app', withMachine('runtime:\n  assignee:\n    take: all\n'))),
      ).rejects.toThrow(MOVED)
      await expect(
        Effect.runPromise(
          resolveLocalRecipeEffect(
            'app',
            withMachine('projects:\n  app:\n    runtime:\n      assignee:\n        take: mine\n'),
          ),
        ),
      ).rejects.toThrow(/projects\.app: how a project's work is run/)
    })
  })

  describe('what belongs in the other file is refused, not dropped', () => {
    it('a steps key in the machine file is a parse error that says where a pass is configured', async () => {
      const resolving = Effect.runPromise(resolveLocalRecipeEffect('app', withMachine('steps:\n  proposed: []\n')))
      await expect(resolving).rejects.toThrow(MachineConfigInvalidError)
      await expect(
        Effect.runPromise(resolveLocalRecipeEffect('app', withMachine('steps:\n  merge: []\n'))),
      ).rejects.toThrow(`it is configured in the recipe, ${HOME}/app/recipe.yml`)
    })

    it("names both when a project's section holds steps and a runtime", async () => {
      const refusing = Effect.runPromise(
        resolveLocalRecipeEffect(
          'app',
          withMachine('projects:\n  app:\n    steps:\n      merge: []\n    runtime:\n      agent: codex\n'),
        ),
      )
      await expect(refusing).rejects.toThrow(/projects\.app\.steps: an attempt is not configured/)
      await expect(
        Effect.runPromise(
          resolveLocalRecipeEffect(
            'app',
            withMachine('projects:\n  app:\n    steps:\n      merge: []\n    runtime:\n      agent: codex\n'),
          ),
        ),
      ).rejects.toThrow(/projects\.app: how a project's work is run/)
    })

    it("so is one under a project's section", async () => {
      await expect(
        Effect.runPromise(
          resolveLocalRecipeEffect('app', withMachine('projects:\n  app:\n    steps:\n      merge: []\n')),
        ),
      ).rejects.toThrow(/projects\.app\.steps: an attempt is not configured in the machine file/)
    })

    /**
     * **A project's section has nothing left to hold** (`#372`): its runtime
     * was the last key, so anything under it is refused by the section's name.
     */
    it("names a project's section whatever it holds", async () => {
      await expect(
        Effect.runPromise(
          resolveLocalRecipeEffect('app', withMachine('projects:\n  app:\n    gates:\n      merge: []\n')),
        ),
      ).rejects.toThrow(/projects\.app: how a project's work is run/)
    })

    it("and anything under the machine's runtime", async () => {
      await expect(
        Effect.runPromise(resolveLocalRecipeEffect('app', withMachine('runtime:\n  tier: guarded\n'))),
      ).rejects.toThrow(MachineConfigInvalidError)
    })

    it("leaves a section some other reader owns alone — the machine's own facts", async () => {
      const resolved = await Effect.runPromise(
        resolveLocalRecipeEffect(
          'app',
          withMachine('database:\n  store: sqlite\ngithub:\n  app_id: "1"\nboard:\n  port: 18000\n'),
        ),
      )
      expect(resolved.recipe.steps.proposed).toHaveLength(1)
    })

    /** `runtime.limits` in the recipe is not refused — it is the recipe's own since `#375`. */
    it('runtime.limits in the recipe is not refused', async () => {
      const read = files({
        [recipePath('app', HOME)]: `${RECIPE}runtime:\n  limits:\n    run:\n      turns: 5\n`,
      })
      const resolved = await Effect.runPromise(
        resolveLocalRecipeEffect('app', { home: HOME, ...skipSandboxHost, signedIn: signed('claude-code'), read }),
      )
      expect(resolved.recipe.runtime.limits.run.turns).toBe(5)
    })
  })
})

/** The one reader of what a recipe's text writes at `runtime.agent`, before any default. */
describe('writtenAgent', () => {
  it('tells a runtime, a value that is not one, and nothing at all apart', () => {
    expect(writtenAgent('runtime:\n  agent: codex\n')).toBe('codex')
    expect(writtenAgent('runtime:\n  agent: claud\n')).toBe('not a runtime')
    expect(writtenAgent('runtime:\n  limits: { turns: 5 }\n')).toBe('absent')
    expect(writtenAgent('version: 2\n')).toBe('absent')
    expect(writtenAgent('runtime: [unclosed\n')).toBe('absent')
  })
})
