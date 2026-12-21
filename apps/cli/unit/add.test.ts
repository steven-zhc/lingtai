import { emptyProject, type ProjectState } from '@lingtai/domain'
import { HOME_FOLDERS } from '@lingtai/env'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { recipePath, ProjectFiles } from '@lingtai/project'
import { type RecipeFiles } from '@lingtai/recipe'
import { reservedNameRefusal, type SetupReader } from '@lingtai/setup'
import type { RuntimeFound } from '@lingtai/setup'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseDocument } from 'yaml'

import { type AddWorld, addFlowEffect, githubProjectEffect, refuse } from '../src/add.ts'
import { fakeDiscussAgents } from '../test/discuss-fakes.ts'

const fx = <A>(f: () => Promise<A>) => Effect.tryPromise({ try: f, catch: (e) => e })
type AddTestWorld = AddWorld & { project: FirstProjectTestWorld }
const addFlow = (flags: Parameters<typeof addFlowEffect>[0], world: AddTestWorld) =>
  Effect.runPromise(addFlowEffect(flags, world).pipe(Effect.provideService(ProjectFiles, world.project.files)))
import type { GitResult } from '../src/first-project.ts'
/**
 * `addFlow` (#400, #435): `lingtai add` driven from `unit/` with no
 * `lingtai.ts` import — that file calls `main()` on import, which is why
 * `addFlow` lives in its own module (`add.ts`'s own header).
 */
import { githubEntryFor } from '../src/machine-askers.ts'
import { stripColour } from '../src/output.ts'
import {
  type FirstProjectTestWorld,
  liftFirstProjectWorld,
  liftPort,
  type PromiseFirstProjectWorld,
} from '../test/first-project-world.ts'
import { flagsFromArgv } from '../test/flags.ts'

const before = process.env['NO_COLOR']
beforeAll(() => {
  process.env['NO_COLOR'] = '1'
})
afterAll(() => {
  if (before === undefined) delete process.env['NO_COLOR']
  else process.env['NO_COLOR'] = before
})

const HOME = '/home/me/.lingtai'

// A lockfile at the root, so `detectSetup` suggests an install command — the
// one recipe question (`setup-build.ts`'s `askInstall`) that refuses an empty
// answer outright rather than reading it as "none": with no `--install` flag
// to short-circuit it, a test that answers every later question `''` needs a
// detected default to take.
const SETUP_READER: SetupReader = {
  has: (path) => Effect.succeed(path === 'pnpm-lock.yaml'),
  read: () => Effect.succeed(null),
}

function mapFiles(initial: Record<string, string> = {}): RecipeFiles {
  const store = new Map(Object.entries(initial))
  return {
    read: async (p) => store.get(p) ?? null,
    replace: async (p, text) => {
      store.set(p, text)
    },
  }
}

type GitPlan = Record<string, GitResult>

function fakeGit(plan: GitPlan): PromiseFirstProjectWorld['git'] {
  return async (dir, args) => {
    const key = `${dir}::${args.join(' ')}`
    const found = plan[key]
    if (found === undefined) throw new Error(`unplanned git call: ${key}`)
    return found
  }
}

const ok = (stdout: string): GitResult => ({ ok: true, stdout, stderr: '' })

const GIT_PLAN: GitPlan = {
  '/repo::rev-parse --show-toplevel': ok('/repo\n'),
  '/repo::rev-parse --verify refs/heads/lingtai-base^{commit}': ok('abc123f\n'),
}

interface Harness {
  world: AddTestWorld
  asked: string[]
  errors: string[]
  logged: string[]
}

/**
 * A TTY: `ask` answers the first prompt `local`, the second `/repo`, and
 * every later one `''` — the default at every later question, including
 * `askRecipe`'s own "use this setup?", which takes every recipe question's
 * default along with it (#435's Done-when 3).
 */
function ttyHarness(): Harness {
  const asked: string[] = []
  const errors: string[] = []
  const project: PromiseFirstProjectWorld = {
    ask: async (prompt) => {
      asked.push(prompt)
      if (asked.length === 1) return 'local'
      if (asked.length === 2) return '/repo'
      return ''
    },
    log: () => {},
    git: fakeGit(GIT_PLAN),
    projects: async () => [],
    locker: { tryLock: async () => ({ ok: true as const, lock: { release: async () => {} } }) },
    files: mapFiles(),
    by: 'human:me',
    store: createMemoryEventStore(),
    home: HOME,
    signedIn: async () => ['claude-code'] as never[],
    runtimes: async () =>
      [{ id: 'claude-code', state: 'signed-in', signedIn: true, detail: 'signed in' }] as RuntimeFound[],
    setupReader: () => SETUP_READER,
    exists: async () => true,
    register: async (payload) => ({ line: `added ${payload.project}`, updated: false }),
    kept: 'Nothing was written',
    history: async () => [],
    inFlight: async () => [],
    removeMirror: async () => {},
    github: {
      ghStatus: async () => ({ ok: false, reason: 'missing', detail: 'gh is not installed' }),
      writeAuth: async () => {},
      app: async () => ({ configured: false }),
      boardUrl: async () => null,
      waitForApp: async () => ({ skipped: true }),
      picker: async () => ({ installations: [], installUrl: null }),
      add: async () => ({ ok: false }),
    },
  }
  const logged: string[] = []
  const world: AddTestWorld = {
    machine: () =>
      Effect.succeed([
        { id: 'github', label: 'github', text: 'gh, signed in as sam', group: 'machine', changed: false },
      ]),
    project: liftFirstProjectWorld(project),
    error: (line) => errors.push(line),
    log: (line) => logged.push(line),
    doctor: () =>
      fx(async () => ({
        report: { ok: 27, notChecked: 10, deferred: 3 },
        toFix: { problems: 0, warnings: 0 },
        blocks: '',
      })),
    store: () => ({ store: 'sqlite', path: `${HOME}/lingtai.db`, from: 'default', where: 'default' }) as never,
    userHome: '/home/me',
  }
  return { world, asked, errors, logged }
}

describe('addFlow at a TTY asks the project and recipe questions, and nothing before them (#435)', () => {
  it('addFlow([], world) registers a local project, asked for through the terminal', async () => {
    const { world, asked, errors } = ttyHarness()

    const code = await addFlow(flagsFromArgv(['--mode', 'solo']), world)

    expect(code).toBe(0)
    expect(errors).toEqual([])
    // Nothing before the project question: no store, no App check that asks
    // anything (`world.github.app()` answers directly, with no prompt).
    expect(asked[0]).toMatch(/a GitHub project, or one on this machine only/)
    // Every later prompt is the directory, the base branch, or a recipe
    // question — `askRecipe`'s "use this setup?" is the only one of
    // those actually reached, since taking its own default (an empty answer)
    // answers every question beneath it without asking again — and then the summary's confirm.
    for (const prompt of asked.slice(1)) {
      expect(prompt).toMatch(
        /the directory of the repository on this machine|the branch this project's recipe governs and merges into|use this setup\?|add this project anyway\?/,
      )
    }
    expect(asked.length).toBeGreaterThan(1)
  })

  it('a bare add that goes local at the prompt keeps the recipe flags it was given (#969)', async () => {
    const { world, errors } = ttyHarness()
    world.repositories = {
      interactive: () => true,
      list: () =>
        fx(async () => {
          throw new Error('local was chosen: the list must not be read')
        }),
    }

    const code = await addFlow(flagsFromArgv(['--mode', 'solo', '--budget', '7']), world)

    expect(errors).toEqual([])
    expect(code).toBe(0)
    const recipe = await world.project.files.read(recipePath('repo', HOME))
    expect(recipe).toMatch(/usd:\s*7\b/)
  })

  it('a local add prints the card with add <project> and doctor’s count (#773)', async () => {
    const { world, logged } = ttyHarness()
    expect(await addFlow(flagsFromArgv(['--mode', 'solo']), world)).toBe(0)
    const rows = logged
      .join('\n')
      .split('\n')
      .map((l) => l.trimStart())
    expect(rows[0]).toBe('add  repo')
    expect(rows.find((l) => l.startsWith('trial '))).toBeDefined()
    expect(rows.find((l) => l.includes('ready — doctor: all 27 passed'))).toBeDefined()
    expect(rows.find((l) => /^(added|Before registering)/.test(l))).toBeUndefined()
    // The last thing printed is the block's last line.
    expect(rows.at(-1)).toBe('4 lingtai start — takes it, if nothing is taking work already')
    expect(rows.find((l) => l.startsWith('[next] 1 lingtai board'))).toBeDefined()
  })
})

describe('a local add offers the credentials once the recipe is written and the project registered (#1613)', () => {
  it('the offer is made after the recipe is on disk and after register, and is handed the recipe and the flags', async () => {
    const { world, logged } = ttyHarness()
    const order: string[] = []
    const register = world.project.register
    world.project.register = (payload) => {
      order.push('register')
      return register(payload)
    }
    let recipeAtOffer: string | null = null
    let handed: unknown
    world.project.credentials = (recipe, flags) =>
      Effect.gen(function* () {
        order.push('offer')
        recipeAtOffer = yield* Effect.promise(async () => world.project.files.read(recipePath('repo', HOME)))
        handed = { agent: recipe.runtime.agent, flags }
        logged.push('<offer>')
      })
    expect(await addFlow(flagsFromArgv(['--mode', 'solo']), world)).toBe(0)
    expect(order).toEqual(['register', 'offer'])
    expect(recipeAtOffer).toMatch(/agent:\s*claude-code/)
    expect(handed).toMatchObject({ agent: 'claude-code', flags: { mode: 'solo' } })
    // Before the card, which is where doctor reads what is still missing.
    const text = logged.join('\n')
    expect(text.indexOf('<offer>')).toBeLessThan(text.indexOf('add  repo'))
  })

  it('probes the runtimes again for the card only when a credential flow ran', async () => {
    const probes = async (ran: boolean | undefined) => {
      const { world } = ttyHarness()
      const runtimes = world.project.runtimes
      let n = 0
      world.project.runtimes = () => {
        n++
        return runtimes()
      }
      world.project.credentials = () => Effect.succeed(ran)
      expect(await addFlow(flagsFromArgv(['--mode', 'solo']), world)).toBe(0)
      return n
    }
    const without = await probes(false)
    expect(await probes(undefined)).toBe(without)
    expect(await probes(true)).toBe(without + 1)
  })

  it('a Ctrl+C in the offer keeps the recipe and the registration, and the add stops with that error', async () => {
    const { world } = ttyHarness()
    let registered = 0
    const register = world.project.register
    world.project.register = (payload) => {
      registered += 1
      return register(payload)
    }
    world.project.credentials = () => Effect.fail(new Error('interrupted at the token'))
    await expect(addFlow(flagsFromArgv(['--mode', 'solo']), world)).rejects.toThrow('interrupted at the token')
    expect(registered).toBe(1)
    expect(await world.project.files.read(recipePath('repo', HOME))).not.toBeNull()
  })
})

describe('add <a directory> names the --local command (#1537)', () => {
  const run = async (positional: string, isDirectory: (path: string) => Effect.Effect<boolean>) => {
    const h = ttyHarness()
    const probed: string[] = []
    // `exists` answers true for everything, as the live one does on EACCES: it is never the evidence.
    h.world.project.exists = () => Effect.succeed(true)
    h.world.isDirectory = (path) => {
      probed.push(path)
      return isDirectory(path)
    }
    // The slug refusal is thrown to the host's edge rather than said through world.error.
    let thrown = ''
    const code = await addFlow({ positional, flags: {}, repeated: {} }, h.world).catch((e: unknown) => {
      thrown = String(e)
      return 1
    })
    return { code, probed, errors: [...h.errors, thrown].join('\n') }
  }

  it('an existing directory is refused with the --local command', async () => {
    const r = await run('/some/existing/dir', (p) => Effect.succeed(p === '/some/existing/dir'))
    expect(r.code).toBe(1)
    expect(r.errors).toContain('lingtai add --local /some/existing/dir')
  })

  it('a valid slug never probes', async () => {
    const r = await run('owner/repo', () => Effect.succeed(true))
    expect(r.probed).toEqual([])
    expect(r.errors).not.toContain('--local')
  })

  it('a path that does not exist still says is not owner/repo', async () => {
    const r = await run('/no/such/dir', () => Effect.succeed(false))
    expect(r.code).toBe(1)
    expect(r.errors).toContain('is not owner/repo')
  })

  it('a probe that could not look (EACCES, a file) gives no hint even though exists says true', async () => {
    const r = await run('/restricted/missing', () => Effect.succeed(false))
    expect(r.errors).toContain('is not owner/repo')
    expect(r.errors).not.toContain('--local')
  })

  it('a probe that fails gives no hint', async () => {
    const r = await run('/denied/dir', () => Effect.fail(new Error('EACCES')) as never)
    expect(r.errors).toContain('is not owner/repo')
    expect(r.errors).not.toContain('--local')
  })
})

describe('a GitHub add ends on the card, not on a dump of every setting (#755)', () => {
  function githubHarness(over: { doctorFails?: boolean; warnings?: string[] } = {}) {
    const h = ttyHarness()
    const files = mapFiles()
    h.world.project.files = files
    h.world.project.github.auth = () => 'gh'
    h.world.project.github.ghStatus = liftPort(async () => ({ ok: true, login: 'sam', scopes: ['repo', 'workflow'] }))
    h.world.project.github.add = liftPort(async (_options, log) => {
      log('reading /h/.lingtai/widgets/recipe.yml — a dump line that must not reach the screen')
      log('  tier guarded')
      return { ok: true, updated: false, warnings: over.warnings ?? [], reach: { kind: 'gh', login: 'sam' } }
    })
    // Never the live client: it would run `gh auth token` and POST to the repository.
    h.world.labels = () => Effect.succeed({ createLabel: async () => 'created' as const })
    h.world.issueForms = () => Effect.succeed({ kind: 'none' })
    h.world.githubDeps = {
      check: () => Effect.succeed(null),
      auth: () => 'gh',
      discussAgents: fakeDiscussAgents(),
      interactive: () => true,
      ghAccess: () => Effect.succeed({ login: 'sam', defaultBranch: 'main' }),
      picker: () => fx(async () => ({ installations: [], installUrl: null })),
      reader: () => fx(async () => SETUP_READER),
      ask: async () => '',
      runtimes: () => fx(async () => [{ id: 'claude-code', state: 'signed-in', signedIn: true, detail: 'signed in' }]),
      history: () => Effect.succeed([]),
      // No network: every branch the list asks about exists, and no compare has a commit.
      client: () =>
        Effect.succeed({
          branchExists: async () => true,
          request: async () => ({ commits: [] }),
          token: async () => 'token',
          refSha: async () => 'sha',
          createBranch: async () => {},
        } as never),
    }
    if (over.doctorFails === true) {
      h.world.doctor = () =>
        fx(async () => ({
          report: { ok: 20, notChecked: 0, deferred: 0 },
          toFix: { problems: 1, warnings: 0 },
          blocks: 'a failing block',
        }))
    }
    const argv = ['acme/widgets', '--mode', 'solo', '--main', 'main', '--install', 'none', '--build', 'none']
    return { ...h, argv }
  }

  /** A machine whose `github.auth` is unset, shared by the early question and `chooseFirstProject`, with every ask counted. */
  function unsetAuthHarness(answer: 'gh' | 'app') {
    const h = githubHarness()
    let auth: 'gh' | 'app' | null = null
    const questions: string[] = []
    const status = async () => ({ ok: true as const, login: 'me', scopes: ['repo', 'workflow'] })
    const count = async (prompt: string) => {
      if (prompt.includes('signed in as me')) questions.push(prompt)
      return prompt.includes('signed in as me') ? answer : ''
    }
    h.world.project.ask = count
    h.world.project.github.auth = () => auth
    h.world.project.github.ghStatus = liftPort(status)
    h.world.project.github.writeAuth = liftPort(async (kind) => {
      auth = kind
    })
    h.world.githubDeps = {
      ...h.world.githubDeps!,
      auth: () => auth,
      githubAuth: (flags) =>
        githubEntryFor(
          {
            ask: async (prompt, shape) => count(shape?.message ?? prompt),
            log: () => {},
            env: {},
            machine: {
              read: () => null,
              write: (_path, text) => {
                auth = parseDocument(text).getIn(['github', 'auth']) as 'gh' | 'app'
              },
            },
            path: '/h/.lingtai/config.yml',
            interactive: true,
            app: () => Effect.succeed({ configured: false }),
            ghStatus: () => fx(status),
          },
          flags,
          'Nothing was written',
        ),
    }
    return { ...h, questions, authNow: () => auth }
  }

  it('asks how this machine reaches GitHub once, and chooseFirstProject does not ask it again (#1487)', async () => {
    const { world, errors, questions, authNow, argv } = unsetAuthHarness('gh')
    const without = argv.filter((a, i) => a !== '--main' && argv[i - 1] !== '--main')
    expect(await addFlow({ ...flagsFromArgv(without), positional: 'acme/widgets' }, world)).toBe(0)
    expect(errors).toEqual([])
    expect(questions).toHaveLength(1)
    expect(authNow()).toBe('gh')
  })

  it('an app answer with --main is asked once as well, and told on rather than asked again (#1487)', async () => {
    const { world, questions, argv } = unsetAuthHarness('app')
    await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)
    expect(questions).toHaveLength(1)
  })

  it('prints the three groups, the github row and the ready line, and none of what add logged', async () => {
    const { world, logged, errors, argv } = githubHarness()
    // The positional is `acme/widgets`; flagsFromArgv reads the rest.
    const parsed = flagsFromArgv(argv)
    expect(await addFlow({ ...parsed, positional: 'acme/widgets' }, world)).toBe(0)
    expect(errors).toEqual([])
    const text = logged.join('\n')
    expect(text).toMatch(/^add {2}widgets$/m)
    expect(text).toMatch(/github\s+gh, signed in as sam/)
    expect(text).toMatch(/code\s+acme\/widgets {2}github/)
    expect(text).toMatch(/works on\s+main/)
    expect(text).toContain('each attempt')
    expect(text).toMatch(/✓ ready — doctor: all 27 passed.*recipe: .*widgets/)
    expect(text).not.toContain('a dump line')
    expect(text).not.toContain('tier guarded')
  })

  /** A `labels` stub that records every name asked, answers `exists` for `bug`, and fails the names in `fail` with a status. */
  function labelStub(world: AddTestWorld, fail: Record<string, number> = {}) {
    const asked: string[] = []
    world.labels = () =>
      Effect.succeed({
        createLabel: async (name: string) => {
          asked.push(name)
          const status = fail[name]
          if (status !== undefined) throw Object.assign(new Error(`GitHub ${status}`), { status })
          return name === 'bug' ? ('exists' as const) : ('created' as const)
        },
      })
    return asked
  }

  it('makes the kinds and lingtai:hold, and the card lists the ones it created, never the one that existed (#1486)', async () => {
    const { world, logged, errors, argv } = githubHarness()
    const asked = labelStub(world)
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)).toBe(0)
    expect(errors).toEqual([])
    expect(asked).toContain('bug')
    expect(asked).toContain('feature')
    expect(asked.at(-1)).toBe('lingtai:hold')
    const row = logged
      .join('\n')
      .split('\n')
      .find((l) => /^\s+labels\s+made /.test(l))!
    expect(row).toContain('feature')
    expect(row).toContain('lingtai:hold')
    expect(row).not.toMatch(/\bbug\b/)
  })

  it('where every label already existed, the card has one labels row saying so (#1580)', async () => {
    const { world, logged, errors, argv } = githubHarness()
    world.labels = () => Effect.succeed({ createLabel: async () => 'exists' as const })
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)).toBe(0)
    expect(errors).toEqual([])
    const rows = logged
      .join('\n')
      .split('\n')
      .filter((l) => /^\s+labels\s/.test(l))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatch(/^ {2}labels {14,}.+ — already there$/)
    expect(rows[0]).toContain('lingtai:hold')
    expect(rows[0]).not.toMatch(/made/)
  })

  it('does not ask for lingtai:pr-fix in solo mode (#1486)', async () => {
    const { world, errors, argv } = githubHarness()
    const asked = labelStub(world)
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)).toBe(0)
    expect(errors).toEqual([])
    expect(asked).toContain('lingtai:hold')
    expect(asked).not.toContain('lingtai:pr-fix')
  })

  it('a label refused with 403 leaves the add at 0, names the label and its gh line, and makes the rest (#1486)', async () => {
    const { world, logged, errors, argv } = githubHarness()
    const asked = labelStub(world, { feature: 403 })
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)).toBe(0)
    expect(errors).toEqual([])
    const text = logged.join('\n')
    expect(text).toContain('feature could not be made — gh label create feature --repo acme/widgets')
    expect(asked).toContain('lingtai:hold')
    expect(text).toMatch(/labels\s+made .*lingtai:hold/)
  })

  it('a client that cannot be built leaves every label unchecked, and the add at 0 (#1486)', async () => {
    const { world, logged, errors, argv } = githubHarness()
    world.labels = () => Effect.fail(new Error('no App'))
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)).toBe(0)
    expect(errors).toEqual([])
    expect(logged.join('\n')).toContain(
      'lingtai:hold could not be checked — gh label create lingtai:hold --repo acme/widgets',
    )
  })

  it('an issue-forms read that fails leaves the add at 0 and the closing on the label line (#1518)', async () => {
    const { world, logged, errors, argv } = githubHarness()
    world.issueForms = () => Effect.die(new Error('403'))
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)).toBe(0)
    expect(errors).toEqual([])
    expect(logged.join('\n')).toContain('gh issue create -R acme/widgets --label bug')
  })

  it('one issue form closes on the form, not on gh issue create (#1518)', async () => {
    const { world, logged, argv } = githubHarness()
    world.issueForms = () => Effect.succeed({ kind: 'one', file: 'new-joke.yml', name: 'New joke' })
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)).toBe(0)
    const text = logged.join('\n')
    expect(text).toContain("open 'https://github.com/acme/widgets/issues/new?template=new-joke.yml")
    expect(text).not.toContain('gh issue create')
  })

  it('a bare add on a gh machine offers the login’s repositories and adds the one picked (#969)', async () => {
    const { world, logged, errors, asked } = githubHarness()
    const offered: string[] = []
    world.project.ask = async (prompt, shape) => {
      asked.push(prompt)
      if (/which repository/.test(prompt)) {
        offered.push(...(shape?.choices ?? []))
        return 'acme/widgets'
      }
      return ''
    }
    world.repositories = {
      interactive: () => true,
      list: () =>
        fx(async () => ({
          kind: 'gh',
          login: 'sam',
          more: true,
          repositories: [
            { owner: 'acme', repo: 'widgets', private: false, slug: 'acme/widgets', onboarded: null },
            { owner: 'acme', repo: 'old', private: false, slug: 'acme/old', onboarded: 'registered' },
          ],
        })),
    }
    const parsed = flagsFromArgv(['--mode', 'solo', '--project', 'github', '--github-auth', 'gh'])

    const code = await addFlow(parsed, world)
    expect(errors).toEqual([])
    expect(code).toBe(0)
    expect(errors).toEqual([])
    expect(logged).toContain('more not shown — type owner/repo')
    // Only what is not already registered is offered, then the way to type one.
    expect(offered).toEqual(['acme/widgets', 'type owner/repo'])
    expect(logged.join('\n')).toMatch(/code\s+acme\/widgets {2}github/)
  })

  it('a bare add with --github-auth gh and a conflicting --github-app is refused before github.auth is written', async () => {
    const { world, errors } = githubHarness()
    world.project.github.auth = () => null
    let answered = 0
    world.githubDeps = {
      ...world.githubDeps!,
      githubAuth: () => {
        answered++
        return Effect.succeed({ auth: 'gh' } as never)
      },
    }
    const code = await addFlow(
      flagsFromArgv(['--mode', 'solo', '--project', 'github', '--github-auth', 'gh', '--github-app', 'create']),
      world,
    )
    expect(code).toBe(1)
    expect(answered).toBe(0)
    expect(errors.join('\n')).toContain('--github-app create')
  })

  it('a bare add with recipe flags still reaches the picker, and the flags go on with the pick (#969)', async () => {
    const { world, errors } = githubHarness()
    world.project.ask = async (prompt) => (/which repository/.test(prompt) ? 'acme/widgets' : '')
    world.repositories = {
      interactive: () => true,
      list: () =>
        fx(async () => ({
          kind: 'gh',
          login: 'sam',
          more: false,
          repositories: [{ owner: 'acme', repo: 'widgets', private: false, slug: 'acme/widgets', onboarded: null }],
        })),
    }
    const parsed = flagsFromArgv([
      '--mode',
      'solo',
      '--project',
      'github',
      '--github-auth',
      'gh',
      '--agent',
      'claude-code',
    ])

    const code = await addFlow(parsed, world)
    expect(errors).toEqual([])
    expect(code).toBe(0)
  })

  it('recipe flags also reach the picker when GitHub is chosen at the prompt, not named (#969)', async () => {
    const { world, errors } = githubHarness()
    world.project.ask = async (prompt) => (/which repository/.test(prompt) ? 'acme/widgets' : '')
    world.repositories = {
      interactive: () => true,
      list: () =>
        fx(async () => ({
          kind: 'gh',
          login: 'sam',
          more: false,
          repositories: [{ owner: 'acme', repo: 'widgets', private: false, slug: 'acme/widgets', onboarded: null }],
        })),
    }
    const code = await addFlow(
      flagsFromArgv(['--mode', 'solo', '--github-auth', 'gh', '--agent', 'claude-code']),
      world,
    )
    expect(errors).toEqual([])
    expect(code).toBe(0)
  })

  it('an installation the App could not list is said, not shown as empty (#969)', async () => {
    const { world, logged } = githubHarness()
    world.project.ask = async (prompt) => (/owner\/repo/.test(prompt) ? 'acme/widgets' : '')
    world.repositories = {
      interactive: () => true,
      list: () =>
        fx(async () => ({
          kind: 'app',
          picker: {
            installUrl: null,
            installations: [
              {
                installation: {
                  id: 7,
                  account: 'acme',
                  permissions: {},
                  repositorySelection: 'all',
                  htmlUrl: null,
                  appSlug: null,
                },
                unanswered: '502 on /installation/repositories: Bad Gateway',
                gaps: [],
                repositories: [],
              },
            ],
          },
        })),
    }

    await addFlow(flagsFromArgv(['--mode', 'solo', '--project', 'github', '--github-auth', 'gh']), world)
    expect(logged.join('\n')).toContain("could not list acme's repositories — 502 on /installation/repositories")
  })

  it('a bare add with no terminal still refuses with exit 2 and reads nothing (#969)', async () => {
    const { world, errors } = githubHarness()
    let read = false
    world.repositories = {
      interactive: () => false,
      list: () =>
        fx(async () => {
          read = true
          throw new Error('must not be asked')
        }),
    }
    const parsed = flagsFromArgv(['--mode', 'solo', '--project', 'github', '--github-auth', 'gh'])

    expect(await addFlow(parsed, world)).toBe(2)
    expect(read).toBe(false)
    expect(errors.join('\n')).toContain('no repository was picked')
  })

  const REGISTERED = (owner: string | null) => ({
    project: 'widgets',
    owner,
    base: 'main',
    configHash: 'h',
    fromSha: null,
    refused: null,
    paused: null,
    removed: null,
    recipe: null,
    sandboxObserved: null,
    highestPr: null,
    hosted: new Map(),
    version: 1,
    lastSeq: null,
  })

  /** A first add, then the project registered and the harness's counters reset: what a rerun is run against. */
  async function registeredHarness() {
    const h = githubHarness()
    const added: unknown[] = []
    const first = h.world.project.github.add
    h.world.project.github.add = ((options, log) => {
      added.push(options)
      return first(options, log)
    }) as typeof first
    const labelled = labelStub(h.world)
    expect(await addFlow({ ...flagsFromArgv(h.argv), positional: 'acme/widgets' }, h.world)).toBe(0)
    h.world.project.projects = liftPort(async () => [REGISTERED('acme')])
    const logBefore = await h.world.project.store!.readAll(0n, 1000)
    const recipeBefore = await h.world.project.files.read(recipePath('widgets'))
    added.length = 0
    labelled.length = 0
    h.asked.length = 0
    h.errors.length = 0
    h.logged.length = 0
    return { ...h, added, labelled, logBefore, recipeBefore }
  }

  it('a rerun taking every answer as it is writes nothing, registers nothing, makes no branch and still makes the labels (#1497)', async () => {
    const h = await registeredHarness()
    expect(await addFlow({ ...flagsFromArgv(h.argv), positional: 'acme/widgets' }, h.world)).toBe(0)
    expect(h.errors).toEqual([])
    expect(h.added).toEqual([])
    expect(await h.world.project.store!.readAll(0n, 1000)).toEqual(h.logBefore)
    expect(await h.world.project.files.read(recipePath('widgets'))).toBe(h.recipeBefore)
    expect(h.labelled).toContain('lingtai:hold')
    expect(stripColour(h.logged.join('\n'))).toMatch(/^add {2}widgets {2}unchanged$/m)
  })

  it('a rerun with --defaults is the same: nothing changes (#1497)', async () => {
    const h = await registeredHarness()
    expect(
      await addFlow({ ...flagsFromArgv(['--defaults', '--mode', 'solo']), positional: 'acme/widgets' }, h.world),
    ).toBe(0)
    expect(h.errors).toEqual([])
    expect(h.added).toEqual([])
    expect(await h.world.project.store!.readAll(0n, 1000)).toEqual(h.logBefore)
  })

  it('a changed answer is written through the recipe once and registers again (#1497)', async () => {
    const h = await registeredHarness()
    const argv = h.argv.map((a) => (a === 'none' ? a : a))
    const changed = [...argv.slice(0, argv.indexOf('--build')), '--build', 'pnpm test', '--check-build', 'no']
    expect(await addFlow({ ...flagsFromArgv(changed), positional: 'acme/widgets' }, h.world)).toBe(0)
    expect(h.errors).toEqual([])
    expect(h.added).toHaveLength(1)
    const log = await h.world.project.store!.readAll(0n, 1000)
    const fresh = log.slice(h.logBefore.length)
    expect(fresh.filter((e) => e.type === 'ProjectRecipeChanged')).toHaveLength(1)
    expect(await h.world.project.files.read(recipePath('widgets'))).toContain('pnpm test')
    expect(stripColour(h.logged.join('\n'))).not.toMatch(/unchanged/)
  })

  it('a rerun asks the prompts a first add asks, in order (#1497)', async () => {
    const first = githubHarness()
    const seen: string[] = []
    const record = (h: ReturnType<typeof githubHarness>, into: string[]) => {
      const ask = h.world.githubDeps!.ask
      h.world.githubDeps = {
        ...h.world.githubDeps!,
        ask: async (prompt, shape) => {
          into.push(prompt)
          return ask(prompt, shape)
        },
      }
    }
    const bare = first.argv
    record(first, seen)
    expect(await addFlow({ ...flagsFromArgv(bare), positional: 'acme/widgets' }, first.world)).toBe(0)
    const again = githubHarness()
    again.world.project.files = first.world.project.files
    again.world.project.store = first.world.project.store
    again.world.project.projects = liftPort(async () => [REGISTERED('acme')])
    const second: string[] = []
    record(again, second)
    expect(await addFlow({ ...flagsFromArgv(bare), positional: 'acme/widgets' }, again.world)).toBe(0)
    expect(second).toEqual(seen)
  })

  it('a repository of the same name under another owner is still refused, before any question (#1497)', async () => {
    const { world, errors, asked, argv } = githubHarness()
    world.project.projects = liftPort(async () => [REGISTERED('acme')])
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'other/widgets' }, world)).toBe(1)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('acme')
    expect(asked).toEqual([])
  })

  it('a rerun whose recipe base is not the registered base registers again rather than answering unchanged (#1497)', async () => {
    const h = await registeredHarness()
    h.world.project.projects = liftPort(async () => [{ ...REGISTERED('acme'), base: 'release' }])
    expect(await addFlow({ ...flagsFromArgv(h.argv), positional: 'acme/widgets' }, h.world)).toBe(0)
    expect(h.added).toHaveLength(1)
  })

  it('a pending project (no ProjectConfigured yet) is registered by the rerun, not answered unchanged (#1497)', async () => {
    const h = await registeredHarness()
    h.world.project.projects = liftPort(async () => [{ ...REGISTERED('acme'), configHash: null }])
    expect(await addFlow({ ...flagsFromArgv([...h.argv, '--defaults']), positional: 'acme/widgets' }, h.world)).toBe(0)
    expect(h.added).toHaveLength(1)
  })

  it('an unchanged rerun still refuses a --local beside the GitHub project (#1497)', async () => {
    const h = await registeredHarness()
    const code = await addFlow(
      { ...flagsFromArgv([...h.argv, '--defaults', '--local', '/another']), positional: 'acme/widgets' },
      h.world,
    )
    expect(code).toBe(1)
    expect(h.errors.join('\n')).toContain('name two different projects')
    expect(h.labelled).toEqual([])
  })

  it('a rerun that registers nothing exits non-zero (#1497)', async () => {
    const h = await registeredHarness()
    h.world.project.projects = liftPort(async () => [{ ...REGISTERED('acme'), base: 'release' }])
    h.world.project.github.add = liftPort(async () => ({ ok: false }) as never)
    expect(await addFlow({ ...flagsFromArgv(h.argv), positional: 'acme/widgets' }, h.world)).toBe(1)
  })

  it('another spelling of a registered repository is refused rather than given a recipe of its own (#1497)', async () => {
    const h = await registeredHarness()
    expect(await addFlow({ ...flagsFromArgv(h.argv), positional: 'acme/Widgets' }, h.world)).toBe(1)
    expect(h.errors.join('\n')).toContain('registered as widgets')
    expect(h.added).toEqual([])
    expect(await h.world.project.files.read(recipePath('Widgets'))).toBeNull()
  })

  it('a removal that lands between the first read and the add lock is refused under the lock, and nothing is written (#1930)', async () => {
    const h = await registeredHarness()
    const removed: ProjectState = {
      ...REGISTERED('acme'),
      removed: { by: 'human:me', archive: 'removed/widgets', seq: 7n, at: new Date('2026-12-01T10:00:00Z') },
    }
    let reads = 0
    // The first read finds a live project on another base, so this rerun registers again; the read under the lock
    // finds it removed.
    h.world.project.projects = liftPort(async () => [
      ++reads === 1 ? { ...REGISTERED('acme'), base: 'release' } : removed,
    ])
    const code = await addFlow({ ...flagsFromArgv([...h.argv, '--defaults']), positional: 'acme/widgets' }, h.world)
    expect(code).toBe(1)
    expect(h.added).toEqual([])
    expect(reads).toBeGreaterThan(1)
    expect(h.errors.join('\n')).toContain('widgets was removed on 2026-12-01 by human:me')
    expect(await h.world.project.store!.readAll(0n, 1000)).toEqual(h.logBefore)
    expect(await h.world.project.files.read(recipePath('widgets'))).toBe(h.recipeBefore)
  })

  it('an unchanged rerun still holds a contradicting --github-auth to the machine (#1497)', async () => {
    const h = await registeredHarness()
    const code = await addFlow(
      { ...flagsFromArgv([...h.argv, '--defaults', '--github-auth', 'app']), positional: 'acme/widgets' },
      h.world,
    )
    expect(code).toBe(1)
    expect(h.errors.join('\n')).toContain('--github-auth app')
    expect(h.labelled).toEqual([])
  })

  it('a rerun over a recipe that does not resolve is refused by name before any question (#1497)', async () => {
    const h = await registeredHarness()
    await h.world.project.files.replace(recipePath('widgets'), 'tier: [unclosed')
    expect(await addFlow({ ...flagsFromArgv(h.argv), positional: 'acme/widgets' }, h.world)).toBe(1)
    expect(h.errors.join('\n')).toContain('does not resolve')
    expect(h.added).toEqual([])
    expect(h.asked).toEqual([])
  })

  it('an owner never recorded is still repaired by adding it again: no question, no recipe written (#968)', async () => {
    const { world, errors, asked } = githubHarness()
    world.project.projects = liftPort(async () => [
      {
        project: 'widgets',
        owner: null,
        base: 'main',
        configHash: 'h',
        fromSha: null,
        refused: null,
        paused: null,
        removed: null,
        recipe: null,
        sandboxObserved: null,
        highestPr: null,
        hosted: new Map(),
        version: 1,
        lastSeq: null,
      },
    ])
    const code = await addFlow({ ...flagsFromArgv(['--mode', 'solo']), positional: 'acme/widgets' }, world)
    expect(errors).toEqual([])
    expect(code).toBe(0)
    expect(asked).toEqual([])
    expect(await world.project.files.read(recipePath('widgets'))).toBeNull()
  })

  it('an owner repair given a project flag is refused, not returned as a success that changed nothing (#1525)', async () => {
    const { world, errors, asked } = githubHarness()
    world.project.projects = liftPort(async () => [
      {
        project: 'widgets',
        owner: null,
        base: 'main',
        configHash: 'h',
        fromSha: null,
        refused: null,
        paused: null,
        removed: null,
        recipe: null,
        sandboxObserved: null,
        highestPr: null,
        hosted: new Map(),
        version: 1,
        lastSeq: null,
      },
    ])
    const code = await addFlow(
      { ...flagsFromArgv(['--mode', 'solo', '--agent', 'codex']), positional: 'acme/widgets' },
      world,
    )
    expect(code).toBe(1)
    expect(errors.join('\n')).toContain('--agent')
    expect(asked).toEqual([])
    expect(await world.project.files.read(recipePath('widgets'))).toBeNull()
  })

  /** `githubProjectEffect` itself, for what `addFlow` does not return: the entries the project list walked. */
  const runProject = (h: { world: AddTestWorld }, argv: readonly string[], command: 'add' | 'init') =>
    Effect.runPromise(
      githubProjectEffect('acme/widgets', { ...flagsFromArgv(argv).flags, github: 'acme/widgets' }, [], h.world, {
        command,
        homeIsNew: false,
      }).pipe(Effect.provideService(ProjectFiles, h.world.project.files)),
    )

  /** The list's entries in the order it walks them, and whether a person was asked, for `--defaults` with every flag given. */
  const WALKED_WITH_DEFAULTS: readonly (readonly [string, boolean])[] = [
    ['where', false],
    ['mode', false],
    ['login', false],
    ['branch', false],
    ['make-branch', false],
    ['move-landing', false],
    ['defaults', true],
    ['writer', false],
    ['writer-model', false],
    ['reviewer', false],
    ['reviewer-model', false],
    ['discuss', false],
    ['sandbox', false],
    ['sandbox-hosts', false],
    ['install', false],
    ['checks', false],
    ['trial', false],
    ['tickets', false],
    ['kinds', false],
    ['landing', false],
    ['findings-judge', false],
    ['triage', false],
    ['refusal-fixes', false],
    ['conflict-resolutions', false],
    ['wall', false],
    ['budget', false],
    ['register', true],
  ]

  it('add owner/repo walks the project list, and the recipe written is what it answered (#1525)', async () => {
    const h = githubHarness()
    const done = await runProject(h, h.argv.slice(1), 'add')
    expect(done.exit).toBe(0)
    expect(h.errors).toEqual([])
    const entries = done.entries ?? []
    expect(entries.map((e) => [e.id, e.asked])).toEqual(WALKED_WITH_DEFAULTS)
    const recipe = parseDocument((await h.world.project.files.read(recipePath('widgets')))!)
    const answered = Object.fromEntries(entries.map((e) => [e.id, e.after]))
    // Every answer the list gave that a recipe field holds is that field.
    expect(recipe.getIn(['branch', 'main'])).toBe(answered['branch'])
    expect(recipe.getIn(['runtime', 'agent'])).toBe(answered['writer'])
    expect(
      (recipe.getIn(['steps', 'review']) as { items: { get: (k: string) => unknown }[] }).items[0]!.get('agent'),
    ).toBe(answered['reviewer'])
    expect(recipe.getIn(['source', 'tickets'])).toBe(answered['tickets'])
    expect((recipe.getIn(['source', 'kinds']) as { toJSON: () => string[] }).toJSON().join(', ')).toBe(
      answered['kinds'],
    )
    // The seeds a new recipe starts from are in it.
    expect(recipe.getIn(['env', 'plantAt'])).toBe('.env.local')
    expect(JSON.stringify(recipe.getIn(['steps', 'end'])?.valueOf())).toContain('close the ticket')
  })

  it('init --github owner/repo walks the same entries as add does, in the same order (#1525)', async () => {
    const added = githubHarness()
    const viaAdd = await runProject(added, added.argv.slice(1), 'add')
    const inited = githubHarness()
    const viaInit = await runProject(inited, inited.argv.slice(1), 'init')
    expect(viaInit.exit).toBe(0)
    expect(viaInit.entries!.map((e) => [e.id, e.asked])).toEqual(WALKED_WITH_DEFAULTS)
    expect(viaAdd.entries!.map((e) => [e.id, e.asked])).toEqual(WALKED_WITH_DEFAULTS)
    expect(await inited.world.project.files.read(recipePath('widgets'))).toBe(
      await added.world.project.files.read(recipePath('widgets')),
    )
  })

  it('add owner/repo --agent codex --kinds documentation is not refused, and the recipe names both (#1525)', async () => {
    const h = githubHarness()
    h.world.githubDeps = {
      ...h.world.githubDeps!,
      runtimes: () =>
        fx(async () => [
          { id: 'claude-code', state: 'signed-in', signedIn: true, detail: 'signed in' },
          { id: 'codex', state: 'signed-in', signedIn: true, detail: 'signed in' },
        ]),
    }
    expect(
      await addFlow(
        { ...flagsFromArgv([...h.argv, '--agent', 'codex', '--kinds', 'documentation']), positional: 'acme/widgets' },
        h.world,
      ),
    ).toBe(0)
    expect(h.errors).toEqual([])
    const recipe = parseDocument((await h.world.project.files.read(recipePath('widgets')))!)
    expect(recipe.getIn(['runtime', 'agent'])).toBe('codex')
    // Not the default four: `bug` is among them, so only the flag's own answer can make this the whole list.
    expect((recipe.getIn(['source', 'kinds']) as { toJSON: () => string[] }).toJSON()).toEqual(['documentation'])
  })

  it('an interrupt at the kinds question writes no recipe, makes no branch and registers nothing, and keeps github.auth (#1525)', async () => {
    const h = unsetAuthHarness('gh')
    const made: string[] = []
    h.world.githubDeps = {
      ...h.world.githubDeps!,
      // Team mode, and the personal branch is not there: the list would have it made, once it is answered to its end.
      client: () =>
        Effect.succeed({
          branchExists: async (name: string) => name === 'main',
          request: async () => ({ commits: [] }),
          token: async () => 'token',
          refSha: async () => 'sha',
          createBranch: async (name: string) => {
            made.push(name)
          },
        } as never),
    }
    const ask = h.world.githubDeps!.ask
    let asked = false
    h.world.githubDeps = {
      ...h.world.githubDeps!,
      ask: async (prompt, shape) => {
        // `use this setup?` defaults to yes, which would answer the kinds without asking.
        if (prompt.startsWith('use this setup?')) return 'no'
        if (prompt.startsWith('which labels are work')) {
          asked = true
          return null
        }
        return ask(prompt, shape)
      },
    }
    const argv = [
      'acme/widgets',
      '--mode',
      'team',
      '--login',
      'sam',
      '--personal',
      'sam/studio',
      '--main',
      'main',
      '--build',
      'none',
    ]
    const code = await addFlow({ ...flagsFromArgv(argv.slice(1)), positional: 'acme/widgets' }, h.world)
    expect(asked).toBe(true)
    expect(code).not.toBe(0)
    expect(made).toEqual([])
    expect(await h.world.project.files.read(recipePath('widgets'))).toBeNull()
    const log = await h.world.project.store!.readAll(0n, 1000)
    expect(log.filter((e) => e.type === 'ProjectConfigured')).toEqual([])
    // The machine entry's answer is the machine's, written before the list (ADR 0125 §9), and stays.
    expect(h.authNow()).toBe('gh')
  })

  it('the same team answers, taken to the end, do make the personal branch — after the list, before registering (#1525)', async () => {
    const h = githubHarness()
    const made: string[] = []
    h.world.githubDeps = {
      ...h.world.githubDeps!,
      client: () =>
        Effect.succeed({
          branchExists: async (name: string) => name === 'main',
          request: async () => ({ commits: [] }),
          token: async () => 'token',
          refSha: async () => 'sha',
          createBranch: async (name: string) => {
            made.push(name)
          },
        } as never),
    }
    const argv = [
      '--mode',
      'team',
      '--login',
      'sam',
      '--personal',
      'sam/studio',
      '--main',
      'main',
      '--defaults',
      '--install',
      'none',
      '--build',
      'none',
    ]
    const done = await Effect.runPromise(
      githubProjectEffect('acme/widgets', { ...flagsFromArgv(argv).flags, github: 'acme/widgets' }, [], h.world, {
        command: 'add',
        homeIsNew: false,
      }).pipe(Effect.provideService(ProjectFiles, h.world.project.files)),
    )
    expect(h.errors).toEqual([])
    expect(done.exit).toBe(0)
    expect(made).toEqual(['sam/studio'])
  })

  it('prints a warning add reported before the card', async () => {
    const { world, logged, argv } = githubHarness({ warnings: ['warning: main is protected (a ruleset). Ask.'] })
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)).toBe(0)
    const text = logged.join('\n')
    expect(text.indexOf('warning: main is protected')).toBeGreaterThan(-1)
    expect(text.indexOf('warning: main is protected')).toBeLessThan(text.indexOf('this machine'))
  })

  it('a doctor failure ends on not ready with its recipe and the blocks, never ready', async () => {
    const { world, logged, argv } = githubHarness({ doctorFails: true })
    expect(await addFlow({ ...flagsFromArgv(argv), positional: 'acme/widgets' }, world)).toBe(0)
    const text = logged.join('\n')
    expect(text).toMatch(/✗ not ready · recipe: /)
    expect(text).toContain('a failing block')
    expect(text).not.toContain('✓ ready')
    // One NEXT line, no number, last.
    const last = stripColour(logged.join('\n').split('\n').at(-1)!)
    expect(last).toMatch(/^\s*\[next\] \S/)
    expect(last).not.toMatch(/ 1 /)
  })
})

describe('a refusal carries ✗', () => {
  it('goes to the world’s own mark where it has one, and to error with a plain ✗ otherwise', () => {
    const errors: string[] = []
    const marked: string[] = []
    const base = { error: (l: string) => errors.push(l) } as unknown as AddWorld
    refuse(base, 'x was not registered')
    expect(errors).toEqual(['✗ x was not registered'])
    refuse({ ...base, fail: (l: string) => marked.push(l) } as AddWorld, 'x was not registered')
    expect(marked).toEqual(['x was not registered'])
    expect(errors).toHaveLength(1)
  })
})

describe('a project named after a folder of the home is refused before anything is asked (#1929)', () => {
  const NAMES = Object.keys(HOME_FOLDERS)
  const mixed = (name: string) =>
    name.charAt(0).toUpperCase() +
    name
      .slice(1)
      .toUpperCase()
      .replace(/^./, (c) => c.toLowerCase())

  it.each(NAMES)('a GitHub add of acme/%s is refused, in any case, and writes nothing', async (name) => {
    for (const spelled of [name, name.toUpperCase(), mixed(name)]) {
      const { world, asked, errors } = ttyHarness()
      const done = await Effect.runPromise(
        githubProjectEffect(
          `acme/${spelled}`,
          { ...flagsFromArgv(['--mode', 'solo']).flags, github: `acme/${spelled}` },
          [],
          world,
          {
            command: 'add',
            homeIsNew: false,
          },
        ).pipe(Effect.provideService(ProjectFiles, world.project.files)),
      )
      expect(done).toEqual({ exit: 1 })
      expect(errors).toEqual([reservedNameRefusal(spelled)])
      expect(errors[0]).toContain(`${name} is a folder of the Lingtai home`)
      expect(asked).toEqual([])
      expect(await world.project.files.read(recipePath(spelled, HOME))).toBeNull()
    }
  })

  it('env-tools and repos2 only start with a reserved word, and are not refused', () => {
    expect(reservedNameRefusal('env-tools')).toBeNull()
    expect(reservedNameRefusal('repos2')).toBeNull()
  })

  it('does not claim nothing was written: init saves machine settings before it reaches a project', () => {
    expect(reservedNameRefusal('env')).not.toMatch(/nothing was written/i)
  })
})

describe('a removed project is refused by lingtai add owner/repo, with and without a rerun (#1930)', () => {
  const removedState = (owner: string | null): ProjectState => ({
    ...emptyProject,
    project: 'widgets',
    owner,
    base: 'main',
    configHash: 'h',
    removed: { by: 'human:me', archive: 'removed/widgets', seq: 7n, at: new Date('2026-12-01T10:00:00Z') },
    version: 2,
  })
  const SENTENCE = `widgets was removed on 2026-12-01 by human:me — its files are in ${HOME}/removed/widgets; choose another name`

  const run = (world: AddTestWorld, spelled: string) =>
    Effect.runPromise(
      githubProjectEffect(
        `acme/${spelled}`,
        { ...flagsFromArgv(['--mode', 'solo']).flags, github: `acme/${spelled}` },
        [],
        world,
        { command: 'add', homeIsNew: false },
      ).pipe(Effect.provideService(ProjectFiles, world.project.files)),
    )

  it.each([['acme'], [null]])('owner %s: refused in any case before a rerun, and nothing is written', async (owner) => {
    for (const spelled of ['widgets', 'Widgets', 'WIDGETS']) {
      const { world, asked, errors } = ttyHarness()
      let added = 0
      world.project.github.add = (async () => {
        added++
        return { ok: true }
      }) as never
      world.project.projects = liftPort(async () => [removedState(owner)])
      expect(await run(world, spelled)).toEqual({ exit: 1 })
      expect(errors).toEqual([SENTENCE])
      expect(asked).toEqual([])
      expect(added).toBe(0)
      expect(await world.project.files.read(recipePath('widgets', HOME))).toBeNull()
      expect(await world.project.store!.readAll(0n, 1000)).toEqual([])
    }
  })
})
