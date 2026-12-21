import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { GhStatus } from '@lingtai/github'
import { ProjectFiles } from '@lingtai/project'
import type { RecipeFiles } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { parseDocument } from 'yaml'

import type { GitResult } from '../src/first-project.ts'
import {
  type AppCheck,
  type DatabaseClient,
  type RuntimeFound,
  databaseCheck,
  initCommandEffect,
  machineRuntimeRefusal,
} from '../src/init.ts'
/**
 * `machineRuntimeRefusal` (#398): a pure function of the machine's
 * `config.yml`, so the migration message for a file still naming a runtime
 * under `runtime:` or `projects:` is tested without an `InitWorld`.
 *
 * Below it (#434, #435): the end of a local `init` — the recipe printed
 * verbatim, `doctor`'s report, and the board line — and the board's own
 * laziness, all driven from `unit/` with no file on disk: `InitWorld.machine`
 * is a `Map`, so `config.yml` is never read through `node:fs`. Every test
 * passes `--store sqlite`, since the `machine` seam's `read` answers null for
 * a path nothing has written — "nothing chosen" — rather than the
 * `LINGTAI_TEST_SQLITE_PATH` the environment used to answer from before this
 * seam existed.
 */
import { githubInitSteps, hereSteps, localInitSteps } from '../src/next-steps.ts'
import { type NextStep, renderNextBlock, renderNextLine, stripColour } from '../src/output.ts'
import { fakeDiscussAgents } from '../test/discuss-fakes.ts'
import { liftPort } from '../test/first-project-world.ts'
import { flagsFromArgv } from '../test/flags.ts'
import { type InitTestWorld, type PromiseInitWorld, liftInitWorld, signalPort } from '../test/init-world.ts'

/** `initCommandEffect`, run to its exit code, the way every test here awaited `initCommand`. */
const initCommand = (args: Parameters<typeof initCommandEffect>[0], world: InitTestWorld): Promise<number> =>
  Effect.runPromise(initCommandEffect(args, world).pipe(Effect.provideService(ProjectFiles, world.files)))

const PATH = '/home/me/.lingtai/config.yml'

describe('machineRuntimeRefusal', () => {
  it('refuses a file naming runtime:', () => {
    const config = parseDocument('runtime:\n  agent: codex\n')
    const refusal = machineRuntimeRefusal(config, PATH)
    expect(refusal).toContain(PATH)
    expect(refusal).toContain('runtime.agent')
  })

  it('refuses a file naming projects:', () => {
    const config = parseDocument('projects:\n  app:\n    runtime:\n      agent: codex\n')
    expect(machineRuntimeRefusal(config, PATH)).not.toBeNull()
  })

  it('is null for a file naming neither', () => {
    const config = parseDocument('database:\n  store: sqlite\n')
    expect(machineRuntimeRefusal(config, PATH)).toBeNull()
  })
})

describe('a file that still names a runtime is refused before the store is asked', () => {
  it('exits 1 on the migration message and never asks', async () => {
    const h = harness()
    const { world, logged, asked, machineFiles } = h
    machineFiles.set(
      `${HOME}/config.yml`,
      'database:\n  store: postgres\n  url: postgres://u:p@h/db\nruntime:\n  agent: codex\n',
    )
    const before = h.machineWrites
    expect(await initCommand(flagsFromArgv([]), world)).toBe(1)
    expect(lines(logged).join('\n')).toContain('runtime.agent in that project')
    expect(asked).toEqual([])
    expect(h.machineWrites).toBe(before)
  })
})

// --------------------------------------------------------------------------

const ENV = { VITEST: '1', HOME: '/nonexistent', LINGTAI_TEST_SQLITE_PATH: '/nonexistent/log.sqlite' }
const HOME = '/nonexistent/.lingtai'

const signedIn = (id: RuntimeFound['id']): RuntimeFound => ({
  id,
  state: 'signed-in',
  signedIn: true,
  detail: 'signed in',
})

interface Harness {
  world: InitTestWorld
  logged: string[]
  asked: string[]
  files: Map<string, string>
  machineFiles: Map<string, string>
  machineWrites: number
  store: ReturnType<typeof createMemoryEventStore>
  registrations: number
  calls: { boardAt: number; board: number }
}

/** Every printed line, split, colour removed. */
function lines(logged: string[]): string[] {
  return logged.flatMap((l) => l.split('\n')).map(stripColour)
}

/** The block `init` should close on, drawn: the last lines printed are exactly these. */
function expectClosesOn(logged: string[], steps: readonly NextStep[]): void {
  const drawn = renderNextBlock(steps).map(stripColour)
  expect(lines(logged).slice(-drawn.length)).toEqual(drawn)
}

/** A failure closes on one `NEXT` line, with no number. */
function expectClosesOnLine(logged: string[], command: string): void {
  expect(lines(logged).at(-1)).toBe(stripColour(renderNextLine(command)))
  expect(lines(logged).at(-1)).not.toMatch(/ 1 /)
}

function harness(
  options: {
    gitPlan?: Record<string, GitResult>
    answers?: (string | null)[]
    app?: AppCheck
    doctor?: () => Promise<{ text: string; failed: boolean; count?: number }>
    boardAt?: string | null
    board?: { url: string } | { refused: string }
    appeared?: { slug: string; owner: string }
    ghStatus?: GhStatus
    cwd?: string
    doctorNext?: string
  } = {},
): Harness {
  const logged: string[] = []
  const asked: string[] = []
  const files = new Map<string, string>()
  const machineFiles = new Map<string, string>()
  const writes = { count: 0 }
  const registrations = { count: 0 }
  const registered: string[] = []
  const store = createMemoryEventStore()
  const calls = { boardAt: 0, board: 0 }
  const answers = [...(options.answers ?? [])]
  const world: PromiseInitWorld = {
    env: ENV,
    machine: {
      read: (path) => machineFiles.get(path) ?? null,
      write: (path, text) => {
        machineFiles.set(path, text)
        writes.count++
      },
      describeHome: () => 'nothing yet',
    },
    log: (line) => logged.push(line),
    ask: async (prompt) => {
      asked.push(prompt)
      return answers.length > 0 ? answers.shift()! : null
    },
    git: async () => 'git version 2.50.0',
    runtimes: async () => [signedIn('claude-code')],
    // A lockfile at the root, so `detectSetup` suggests an install command —
    // the one question (`setup-build.ts`'s `askInstall`) that refuses an
    // empty answer outright rather than taking one as "none": a test that
    // answers every question empty, with no `--install` flag, needs a
    // detected default to answer against.
    exists: async () => true,
    setupReader: () => ({ has: (path) => Effect.succeed(path === 'pnpm-lock.yaml'), read: () => Effect.succeed(null) }),
    database: async () => ({ ok: true, schema: { created: false, repaired: [] } }),
    ghStatus: async () => options.ghStatus ?? { ok: false, reason: 'missing', detail: 'gh is not installed' },
    app: async () => options.app ?? { configured: false },
    appeared: async () => options.appeared ?? { slug: 'lingtai-me', owner: 'me' },
    pressed: (signal) => new Promise((resolve) => signal.addEventListener('abort', () => resolve(), { once: true })),
    boardAt: async () => {
      calls.boardAt++
      return options.boardAt ?? null
    },
    board: async () => {
      calls.board++
      return options.board ?? { url: 'http://127.0.0.1:17820' }
    },
    open: async () => true,
    runGit: async (dir, args) => {
      const found = (options.gitPlan ?? {})[`${dir}::${args.join(' ')}`]
      if (found === undefined) throw new Error(`unplanned git call: ${dir}::${args.join(' ')}`)
      return found
    },
    projects: async () =>
      registered.map((project) => ({ project, name: project, owner: null, removed: null }) as never),
    locker: { tryLock: async () => ({ ok: true as const, lock: { release: async () => {} } }) },
    cwd: options.cwd ?? '/elsewhere',
    files: {
      read: async (p) => files.get(p) ?? null,
      replace: async (p, text) => {
        files.set(p, text)
      },
    } as RecipeFiles,
    store,
    signedIn: async () => ['claude-code'] as never[],
    registerLocal: async (payload) => {
      registrations.count++
      registered.push(payload.project)
      return { line: `added ${payload.project}`, updated: false }
    },
    history: async () => [],
    doctor: async () => {
      const said: { text: string; failed: boolean; count?: number } = await (
        options.doctor ??
        (async () => ({ text: 'doctor: 3 ok, 0 not checked here, 0 not implemented yet, 0 failed', failed: false }))
      )()
      return {
        report: { ok: 3, notChecked: 0, deferred: 0 },
        toFix: said.failed ? { problems: said.count ?? 1, warnings: 0 } : { problems: 0, warnings: said.count ?? 0 },
        blocks: said.text,
        ...(options.doctorNext === undefined ? {} : { next: options.doctorNext }),
      }
    },
  }
  return {
    world: liftInitWorld(world),
    logged,
    asked,
    files,
    machineFiles,
    store,
    get registrations() {
      return registrations.count
    },
    get machineWrites() {
      return writes.count
    },
    calls,
  }
}

const LOCAL_ARGS = ['--local', '/repo', '--store', 'sqlite', '--defaults', '--mode', 'solo', '--install', 'none']

describe('lingtai init ends by printing the recipe, doctor, and the board line (#434)', () => {
  const GIT_PLAN: Record<string, GitResult> = {
    '/repo::rev-parse --show-toplevel': { ok: true, stdout: '/repo\n', stderr: '' },
    '/repo::rev-parse --verify refs/heads/lingtai-base^{commit}': { ok: true, stdout: 'abc123f\n', stderr: '' },
    '/repo::rev-parse --verify refs/heads/main^{commit}': { ok: true, stdout: 'abc123f\n', stderr: '' },
  }

  it('a local init prints the recipe path, the file exactly as written, then doctor, and exits 0 even when doctor warns', async () => {
    const warning =
      'note   a daemon that has never run — nothing has started it yet\n\n2 ok, 1 to note, 0 not checked here, 0 not implemented yet, 0 failed'
    const { world, logged, files, machineFiles } = harness({
      gitPlan: GIT_PLAN,
      answers: [''],
      doctor: async () => ({ text: warning, failed: false, count: 1 }),
    })

    const code = await initCommand(
      flagsFromArgv(['--local', '/repo', '--store', 'sqlite', '--defaults', '--mode', 'solo', '--install', 'none']),
      world,
    )
    expect(code).toBe(0)

    // A config written through `world.machine`, and a recipe that resolves
    // (#435's Done-when 1) — `registerLocal` is only reached once
    // `resolveLocalRecipe` has succeeded on the file just written.
    expect(machineFiles.get(`${HOME}/config.yml`)).toContain('store: sqlite')

    const path = `${HOME}/repo/recipe.yml`
    const written = files.get(path)
    expect(written).toBeDefined()

    const readyIndex = logged.findIndex((line) => line.includes(path) && /ready/.test(line))
    expect(readyIndex).toBeGreaterThan(-1)
    // The path only — the file's body is not printed.
    expect(logged.join('\n')).not.toContain('repo:')

    // The ready line, then doctor's blocks.
    const doctorIndex = logged.indexOf(warning)
    expect(doctorIndex).toBe(readyIndex + 1)

    // Doctor's warning is printed, and it never sets the exit code.
    expect(code).toBe(0)
    expectClosesOn(logged, localInitSteps(true))
  })

  it('under NO_COLOR, a local init with --defaults ends on the card and nothing between the questions and it (#773)', async () => {
    const before = process.env['NO_COLOR']
    process.env['NO_COLOR'] = '1'
    try {
      const { world, logged } = harness({
        gitPlan: GIT_PLAN,
        answers: [''],
        doctor: async () => ({ text: 'doctor: 3 ok', failed: false }),
      })
      const code = await initCommand(
        flagsFromArgv(['--local', '/repo', '--store', 'sqlite', '--defaults', '--mode', 'solo', '--install', 'none']),
        world,
      )
      expect(code).toBe(0)
      const text = logged.join('\n')
      expect(stripColour(text)).toBe(text)
      for (const gone of ['Machine', 'Store', 'GitHub App', 'Projects', 'Before registering', 'Board']) {
        expect(text).not.toMatch(new RegExp(`^${gone}$`, 'm'))
      }
      expect(text).not.toMatch(/^added .* tier /m)
      expect(text).not.toMatch(/^(tickets|kinds|landing) {2,}/m)
      expect(text).not.toContain('no board was started')
      expect(text).not.toContain('manifest flow')
      const rows = text.split('\n').map((l) => l.trimStart())
      const row = (label: string) => rows.find((l) => l.startsWith(`${label} `))
      expect(rows).toContain('init  repo')
      expect(row('home')).toMatch(/^home\s+~\/\.lingtai\s+new$/)
      expect(row('log')).toMatch(/^log\s+SQLite/)
      expect(row('agents')).toMatch(/claude-code/)
      expect(row('tickets')).toBeDefined()
      expect(row('trial')).toBeDefined()
      expect(text).toMatch(/ready/)
      expect(text).toContain('/nonexistent/.lingtai/repo/recipe.yml')
      expect(text).toContain('[next] 1 lingtai board — the board, leave it running')
    } finally {
      if (before === undefined) delete process.env['NO_COLOR']
      else process.env['NO_COLOR'] = before
    }
  })

  it('with two warnings the ready line is followed by both of doctor’s blocks, then the closing line (#773)', async () => {
    const { world, logged } = harness({
      gitPlan: GIT_PLAN,
      answers: [''],
      doctor: async () => ({ text: 'note   first block\n\nnote   second block', failed: false, count: 2 }),
    })
    expect(await initCommand(flagsFromArgv(LOCAL_ARGS), world)).toBe(0)
    const text = stripColour(logged.join('\n'))
    const ready = text.indexOf('✓ ready · 2 warnings')
    expect(ready).toBeGreaterThan(-1)
    expect(text.indexOf('first block')).toBeGreaterThan(ready)
    expect(text.indexOf('second block')).toBeGreaterThan(text.indexOf('first block'))
    expect(text.indexOf('[next]')).toBeGreaterThan(text.indexOf('second block'))
  })

  it('init --project github ends on this machine alone, then a ready line with no recipe (#755)', async () => {
    const { world, logged } = harness({
      ghStatus: { ok: true, login: 'steven', scopes: ['repo', 'workflow'] },
    })
    world.ask = async (question) =>
      /a GitHub project/.test(question) ? 'github' : /signed in as steven/.test(question) ? '' : null
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite', '--day-usd', '100']), world)).toBe(0)
    const text = stripColour(logged.join('\n'))
    expect(text).toMatch(/^this machine$/m)
    expect(text).toMatch(/github\s+gh, signed in as steven/)
    expect(text).not.toMatch(/^(Machine|Store|GitHub App)$/m)
    expect(text).not.toContain('this project')
    expect(text).not.toContain('each attempt')
    expect(text).not.toContain('the recipe is written once')
    expect(text).toMatch(/^✓ ready — doctor: [^\n]*[^\n]$/m)
    expect(text).not.toMatch(/ready[^\n]*recipe:/)
  })

  it('a local init exits 0 even when doctor throws, and prints why it did not finish', async () => {
    const { world, logged } = harness({
      gitPlan: GIT_PLAN,
      answers: [''],
      doctor: async () => {
        throw new Error('the beacon file does not parse')
      },
    })

    const code = await initCommand(
      flagsFromArgv(['--local', '/repo', '--store', 'sqlite', '--defaults', '--mode', 'solo', '--install', 'none']),
      world,
    )

    expect(code).toBe(0)
    expect(stripColour(logged.join('\n'))).toContain(
      'not ready — doctor did not finish (the beacon file does not parse)',
    )
    expectClosesOnLine(logged, 'lingtai doctor --verbose')
  })

  const LOCAL = LOCAL_ARGS

  it('with a board serving and doctor green, the one closing line is ticket new and run', async () => {
    const { world, logged } = harness({ gitPlan: GIT_PLAN, answers: [''], boardAt: 'http://127.0.0.1:17820' })
    expect(await initCommand(flagsFromArgv(LOCAL), world)).toBe(0)
    expectClosesOn(logged, localInitSteps(false))
  })

  it('a failing doctor closes on its first fix, alone', async () => {
    const { world, logged } = harness({
      gitPlan: GIT_PLAN,
      answers: [''],
      boardAt: 'http://127.0.0.1:17820',
      doctor: async () => ({ text: '1 failed', failed: true }),
      doctorNext: 'lingtai init',
    })
    expect(await initCommand(flagsFromArgv(LOCAL), world)).toBe(0)
    expectClosesOnLine(logged, 'lingtai init')
    expect(lines(logged).filter((l) => l.includes('[next]'))).toHaveLength(1)
  })

  it('exactly one NEXT block appears on the local path, and it is the last', async () => {
    const { world, logged } = harness({ gitPlan: GIT_PLAN, answers: [''] })
    expect(await initCommand(flagsFromArgv(LOCAL), world)).toBe(0)
    expect(lines(logged).filter((l) => l.includes('[next]'))).toHaveLength(1)
    expectClosesOn(logged, localInitSteps(true))
  })

  it('re-running init on a machine with a project ends the same way, once', async () => {
    const { world, logged } = harness({ gitPlan: GIT_PLAN, answers: [''] })
    world.projects = liftPort(async () => [{ name: 'repo', removed: null }] as never)
    // Machine-only reruns take defaults without a terminal; --defaults also belongs to the project list.
    world.interactive = false
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), world)).toBe(0)
    expect(lines(logged).filter((l) => l.includes('[next]'))).toHaveLength(1)
    // The directory is not a git repository here (no git plan for it): `lingtai add` asks which.
    expectClosesOn(logged, hereSteps({ kind: 'outside' }).steps)
  })

  it('a local init never binds a board, though it probes the port once to say whether one is already running', async () => {
    const { world, calls } = harness({ gitPlan: GIT_PLAN, answers: [''] })

    const code = await initCommand(
      flagsFromArgv(['--local', '/repo', '--store', 'sqlite', '--defaults', '--mode', 'solo', '--install', 'none']),
      world,
    )
    expect(code).toBe(0)
    expect(calls).toEqual({ boardAt: 1, board: 0 })
  })

  it('a local init, with a board already running on the port, does not name a `lingtai board` that would refuse', async () => {
    const { world, logged, calls } = harness({ gitPlan: GIT_PLAN, answers: [''], boardAt: 'http://127.0.0.1:17820' })

    const code = await initCommand(
      flagsFromArgv(['--local', '/repo', '--store', 'sqlite', '--defaults', '--mode', 'solo', '--install', 'none']),
      world,
    )
    expect(code).toBe(0)
    expect(calls).toEqual({ boardAt: 1, board: 0 })
    // The card has no row for the board; the block simply does not name `lingtai board`.
    expect(logged.join('\n')).not.toContain('the board was already running')
    expectClosesOn(logged, localInitSteps(false))
  })

  it('a local init on a machine with a configured App says nothing of it', async () => {
    const { world, logged } = harness({
      gitPlan: GIT_PLAN,
      answers: [''],
      app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' } as never,
    })
    expect(
      await initCommand(
        flagsFromArgv(['--local', '/repo', '--store', 'sqlite', '--defaults', '--mode', 'solo']),
        world,
      ),
    ).toBe(0)
    const text = logged.join('\n')
    expect(text).not.toContain('GitHub App')
    expect(text).not.toContain('it answered')
  })

  it('a GitHub init with a configured App names it on the github row', async () => {
    const { world, logged } = harness({
      app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' } as never,
    })
    world.ask = async (question) => (/a GitHub project/.test(question) ? 'github' : null)
    expect(
      await initCommand(flagsFromArgv(['--store', 'sqlite', '--day-usd', '100', '--github-auth', 'app']), world),
    ).toBe(0)
    const text = logged.join('\n')
    expect(text).toMatch(/github\s+the App lingtai-me/)
    expect(text.match(/the App lingtai-me/g)).toHaveLength(1)
  })

  it('a re-run on a machine with projects and a configured App names it on the github row once', async () => {
    const { world, logged } = harness({
      app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' } as never,
    })
    world.projects = liftPort(async () => [{ name: 'repo', removed: null }] as never)
    // Machine-only reruns take defaults without a terminal; --defaults also belongs to the project list.
    world.interactive = false
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), world)).toBe(0)
    const text = logged.join('\n')
    expect(text).toMatch(/github\s+the App lingtai-me/)
    expect(text.match(/the App lingtai-me/g)).toHaveLength(1)
  })

  it('the GitHub branch starts the board only when boardUrl() is first asked, and only once', async () => {
    let countsWhenProjectAsked: { boardAt: number; board: number } | null = null
    const { world, calls, logged } = harness({
      // The project-and-App question (#393) is answered directly, and the
      // moment of answering it is also the moment to check the board has not
      // started yet — nothing upstream has asked for a URL before this.
      answers: [],
    })
    world.ask = async (question) => {
      if (/a GitHub project/.test(question)) {
        countsWhenProjectAsked = { ...calls }
        return 'github'
      }
      if (/GitHub App of its own/.test(question)) return 'app'
      if (/the GitHub App now/.test(question)) return 'create'
      return null
    }

    const code = await initCommand(flagsFromArgv(['--store', 'sqlite', '--day-usd', '100']), world)
    expect(code).toBe(0)

    expect(countsWhenProjectAsked).toEqual({ boardAt: 0, board: 0 })
    // Asked for twice over the run — once for `waitForApp`'s own URL, once
    // more to print "next, install it…" — and started only once: `startBoard`
    // memoises rather than asking `boardAt`/`board` a second time.
    expect(calls).toEqual({ boardAt: 1, board: 1 })
    expect(logged.join('\n')).toContain('the board keeps running in this terminal')
    // On the card's path the line stands alone after the card: no heading, no indent of its own.
    expect(logged).toContain(
      'the board keeps running in this terminal — ctrl-c stops it, and lingtai board starts it again',
    )
    expect(logged).not.toContain('Board')
    expect(lines(logged).filter((l) => l.includes('[next]'))).toHaveLength(1)
    expectClosesOn(logged, githubInitSteps('http://127.0.0.1:17820/setup/repository'))
  })

  it('the App skipped closes on lingtai add, last and once', async () => {
    const { world, logged } = harness()
    world.pressed = signalPort(async () => {})
    world.appeared = signalPort(
      (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
    )
    world.ask = async (question) =>
      /a GitHub project/.test(question)
        ? 'github'
        : /GitHub App of its own/.test(question)
          ? 'app'
          : /the GitHub App now/.test(question)
            ? 'create'
            : null
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite', '--day-usd', '100']), world)).toBe(0)
    expect(lines(logged).filter((l) => l.includes('[next]'))).toHaveLength(1)
    expectClosesOn(logged, githubInitSteps())
  })

  it('a configured App closes on lingtai add, last and once', async () => {
    const { world, logged } = harness({ app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' } as never })
    world.ask = async (question) => (/a GitHub project/.test(question) ? 'github' : null)
    expect(
      await initCommand(flagsFromArgv(['--store', 'sqlite', '--day-usd', '100', '--github-auth', 'app']), world),
    ).toBe(0)
    expect(lines(logged).filter((l) => l.includes('[next]'))).toHaveLength(1)
    expectClosesOn(logged, githubInitSteps())
  })

  it('a re-run with a configured App and projects closes on the directory block', async () => {
    const { world, logged } = harness({ app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' } as never })
    world.projects = liftPort(async () => [{ name: 'repo', removed: null }] as never)
    // Machine-only reruns take defaults without a terminal; --defaults also belongs to the project list.
    world.interactive = false
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), world)).toBe(0)
    expectClosesOn(logged, hereSteps({ kind: 'outside' }).steps)
  })
})

// --------------------------------------------------------------------------

/**
 * #400's four Done-when tests (#435): `init` driven end to end with an
 * injected world — no `node:fs`, no database, no network.
 */
describe('init and add, driven end to end from unit/ (#400, #435)', () => {
  const GIT_PLAN: Record<string, GitResult> = {
    '/repo::rev-parse --show-toplevel': { ok: true, stdout: '/repo\n', stderr: '' },
    '/repo::rev-parse --verify refs/heads/lingtai-base^{commit}': { ok: true, stdout: 'abc123f\n', stderr: '' },
    '/repo::rev-parse --verify refs/heads/main^{commit}': { ok: true, stdout: 'abc123f\n', stderr: '' },
  }

  it('a non-TTY init with every question answered by a flag writes a config and a recipe that resolves, and exits 0', async () => {
    const { world, files, machineFiles, logged } = harness({ gitPlan: GIT_PLAN })

    const code = await initCommand(
      flagsFromArgv([
        '--local',
        '/repo',
        '--store',
        'sqlite',
        '--main',
        'main',
        '--defaults',
        '--mode',
        'solo',
        '--install',
        'none',
      ]),
      world,
    )

    expect(code).toBe(0)
    expect(machineFiles.get(`${HOME}/config.yml`)).toContain('store: sqlite')
    const path = `${HOME}/repo/recipe.yml`
    expect(files.get(path)).toBeDefined()
    expect(logged.some((line) => line.includes(path))).toBe(true)
  })

  it('--defaults, with every other question also answered by a flag, asks nothing — not the store, not the project, not a recipe question', async () => {
    const { world, asked } = harness({ gitPlan: GIT_PLAN })

    const code = await initCommand(
      flagsFromArgv([
        '--local',
        '/repo',
        '--store',
        'sqlite',
        '--main',
        'main',
        '--defaults',
        '--mode',
        'solo',
        '--install',
        'none',
      ]),
      world,
    )

    expect(code).toBe(0)
    expect(asked).toEqual([])
  })

  it('a re-run with every answer empty leaves config.yml and recipe.yml byte-for-byte unchanged, and writes the machine file no further', async () => {
    const h = harness({ gitPlan: GIT_PLAN })
    // Every question's own default, including "use this setup?" itself —
    // which, taken, answers every recipe question underneath it too, so a
    // re-run needs nothing scripted beyond this one function.
    h.world.ask = async () => ''

    const argv = ['--local', '/repo', '--mode', 'solo']
    const first = await initCommand(flagsFromArgv(argv), h.world)
    expect(first).toBe(0)

    const configKey = `${HOME}/config.yml`
    const recipeKey = `${HOME}/repo/recipe.yml`
    const configAfterFirst = h.machineFiles.get(configKey)
    const recipeAfterFirst = h.files.get(recipeKey)
    expect(configAfterFirst).toBeDefined()
    expect(recipeAfterFirst).toBeDefined()
    const writesAfterFirst = h.machineWrites
    const registeredAfterFirst = h.registrations
    const eventsAfterFirst = (await h.store.read('prj-repo')).length

    expect(await initCommand(flagsFromArgv(argv), h.world)).toBe(0)
    // The rerun asked its questions (#1473) and took every default: no registration, no event on the project.
    expect(h.registrations).toBe(registeredAfterFirst)
    expect((await h.store.read('prj-repo')).length).toBe(eventsAfterFirst)

    // A settled store is asked about again and, answered the same, not rewritten (0125 §6), and a
    // recipe re-asked with every answer unchanged renders no differently
    // (`write.ts`'s `editRecipe`) — so the second run changes neither file.
    expect(h.machineFiles.get(configKey)).toBe(configAfterFirst)
    expect(h.files.get(recipeKey)).toBe(recipeAfterFirst)
    expect(h.machineWrites).toBe(writesAfterFirst)
  })
})

describe('lingtai init asks how this machine reaches GitHub (#710)', () => {
  it('a signed-in gh is the default: github.auth is written, no board starts, and it ends with lingtai add', async () => {
    const { world, calls, logged, machineFiles } = harness({
      ghStatus: { ok: true, login: 'steven', scopes: ['repo', 'workflow'] },
    })
    let opened = 0
    world.open = liftPort(async () => {
      opened++
      return true
    })
    world.ask = async (question) =>
      /a GitHub project/.test(question) ? 'github' : /signed in as steven/.test(question) ? '' : null

    const code = await initCommand(flagsFromArgv(['--store', 'sqlite', '--day-usd', '100']), world)
    expect(code).toBe(0)
    expect(parseDocument(machineFiles.get('/nonexistent/.lingtai/config.yml')!).getIn(['github', 'auth'])).toBe('gh')
    expect(calls.board).toBe(0)
    expect(opened).toBe(0)
    expect(lines(logged).filter((l) => l.includes('[next]'))).toHaveLength(1)
    expectClosesOn(logged, githubInitSteps())
    expect(logged.join('\n')).not.toContain('GitHub App')
  })

  it('a failing doctor closes the gh path on one NEXT line; a warning closes on the block', async () => {
    const run = async (doctor: () => Promise<{ text: string; failed: boolean; count?: number }>) => {
      const { world, logged } = harness({
        ghStatus: { ok: true, login: 'steven', scopes: ['repo', 'workflow'] },
        doctor,
      })
      world.ask = async (question) =>
        /a GitHub project/.test(question) ? 'github' : /signed in as steven/.test(question) ? '' : null
      expect(await initCommand(flagsFromArgv(['--store', 'sqlite', '--day-usd', '100']), world)).toBe(0)
      return logged
    }
    const failed = await run(async () => ({ text: '1 failed', failed: true }))
    expectClosesOnLine(failed, 'lingtai doctor --verbose')
    const warned = await run(async () => ({ text: '1 warning', failed: false }))
    expectClosesOn(warned, githubInitSteps())
  })

  it('--github-auth gh signed out refuses by name and writes no github.auth', async () => {
    const { world, logged, machineFiles } = harness()
    const code = await initCommand(
      flagsFromArgv(['--store', 'sqlite', '--project', 'github', '--github-auth', 'gh']),
      world,
    )
    expect(code).toBe(1)
    expect(stripColour(logged.join('\n'))).toContain('gh was chosen, but gh is not installed')
    const file = machineFiles.get('/nonexistent/.lingtai/config.yml') ?? ''
    expect(file).not.toContain('auth: gh')
  })
})

describe('init on a machine that already has projects names the directory it was run in (#756)', () => {
  const run = async (cwd: string, plan: Record<string, GitResult>, files: Record<string, string> = {}) => {
    const { world, logged, files: store } = harness({ gitPlan: plan, cwd })
    for (const [k, v] of Object.entries(files)) store.set(k, v)
    world.projects = liftPort(async () => [{ project: 'widgets', owner: 'acme', removed: null }] as never)
    // Machine-only reruns take defaults without a terminal; --defaults also belongs to the project list.
    world.interactive = false
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), world)).toBe(0)
    return logged
  }

  it('an unregistered repository gets `is not a project here` and add --local with its absolute top level', async () => {
    const logged = await run('/work/clone', {
      '/work/clone::rev-parse --show-toplevel': { ok: true, stdout: '/work/clone\n', stderr: '' },
    })
    const { preface, steps } = hereSteps({ kind: 'unregistered', toplevel: '/work/clone' })
    expect(lines(logged)).toContain(preface)
    expectClosesOn(logged, steps)
    expect(steps[0]!.command).toBe('lingtai add --local /work/clone')
  })

  it('a registered project (name compared case-insensitively) is offered a ticket and start', async () => {
    const logged = await run(
      '/work/Widgets',
      { '/work/Widgets::rev-parse --show-toplevel': { ok: true, stdout: '/work/Widgets\n', stderr: '' } },
      {
        [`${HOME}/widgets/recipe.yml`]:
          'version: 2\nbranch:\n  main: main\nenv:\n  plantAt: .env.local\nsource:\n  tickets: github\n  kinds: [bug, feature]\n',
      },
    )
    expectClosesOn(logged, [
      { command: 'gh issue create -R acme/widgets --label bug', for: 'a ticket for it, with a kind label' },
      { command: 'lingtai start', for: 'takes it, if nothing is taking work already' },
    ])
  })

  it('an omitted source.tickets is github, and kinds under steps.claim queue are the ones named', async () => {
    const logged = await run(
      '/work/widgets',
      { '/work/widgets::rev-parse --show-toplevel': { ok: true, stdout: '/work/widgets\n', stderr: '' } },
      {
        [`${HOME}/widgets/recipe.yml`]:
          'version: 2\nbranch:\n  main: main\nenv:\n  plantAt: .env.local\nsource:\n  kinds: [obsolete]\nsteps:\n  claim:\n    - name: pick\n      queue:\n        kinds: [tech debt, bug]\n        exclude: []\n        backoff: 1h\n        assignee:\n          take: unassigned\n',
      },
    )
    expect(lines(logged).join('\n')).toContain("gh issue create -R acme/widgets --label 'tech debt'")
    expect(lines(logged).join('\n')).not.toContain('--assignee')
  })

  it('a git failure is not inside a repository, never a project', async () => {
    const logged = await run('/tmp/x', { '/tmp/x::rev-parse --show-toplevel': { ok: false, stdout: '', stderr: 'no' } })
    expectClosesOn(logged, hereSteps({ kind: 'outside' }).steps)
    expect(lines(logged).join('\n')).not.toContain('is not a project here')
  })

  it('a failed doctor drops the preface and closes on its one line', async () => {
    const { world, logged } = harness({
      gitPlan: { '/work/clone::rev-parse --show-toplevel': { ok: true, stdout: '/work/clone\n', stderr: '' } },
      cwd: '/work/clone',
      doctor: async () => ({ text: '1 failed', failed: true }),
      doctorNext: 'lingtai init',
    })
    world.projects = liftPort(async () => [{ project: 'widgets', owner: 'acme', removed: null }] as never)
    // Machine-only reruns take defaults without a terminal; --defaults also belongs to the project list.
    world.interactive = false
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), world)).toBe(0)
    expectClosesOnLine(logged, 'lingtai init')
    expect(lines(logged).join('\n')).not.toContain('is not a project here')
  })
})

describe('the database check answers { ok: false, why } for a defect too (#1114)', () => {
  const URL_ = 'postgres://me:secret@db.example:5432/lingtai'
  /** A client whose first query throws before it returns a promise — `createSchemaEffect` makes that a defect. */
  const dying = (ended: { count: number }): DatabaseClient => ({
    query: () => {
      throw new Error('connection dropped')
    },
    connect: async () => {},
    end: async () => {
      ended.count++
    },
  })

  it('a client that dies is { ok: false, why }, and is ended', async () => {
    const ended = { count: 0 }
    const check = await Effect.runPromise(databaseCheck(URL_, () => Effect.succeed(dying(ended))))
    expect(check).toEqual({ ok: false, why: 'connection dropped' })
    expect(ended.count).toBe(1)
  })

  it('a client that will not connect is { ok: false, why }', async () => {
    const client: DatabaseClient = {
      ...dying({ count: 0 }),
      connect: async () => {
        throw new Error('connection refused')
      },
    }
    expect(await Effect.runPromise(databaseCheck(URL_, () => Effect.succeed(client)))).toEqual({
      ok: false,
      why: 'connection refused',
    })
  })

  it('chooseStore prints the sentence it printed when the check came back a refusal', async () => {
    const { world, logged } = harness()
    world.database = (url) => databaseCheck(url, () => Effect.succeed(dying({ count: 0 })))
    const code = await initCommand(flagsFromArgv(['--database-url', URL_]), world)
    expect(code).toBe(1)
    expect(lines(logged).at(-1)).toContain(
      'postgres://me:***@db.example:5432/lingtai does not answer — connection dropped. Nothing was written',
    )
  })
})

describe('lingtai init asks the store again (#1474)', () => {
  const CONFIG = '/nonexistent/.lingtai/config.yml'
  const URL = 'postgres://user:secret@db.example.com:5432/lingtai'

  it('another database is written, and the output says the log is new and empty and nothing was copied', async () => {
    const h = harness()
    h.machineFiles.set(CONFIG, `database:\n  store: postgres\n  url: ${URL}\n`)
    const code = await initCommand(
      flagsFromArgv(['--store', 'sqlite', '--day-usd', '100', '--github-auth', 'none']),
      h.world,
    )
    // No project is named, so it stops at the project question — after the store is written and said.
    expect(code).toBe(1)
    const doc = parseDocument(h.machineFiles.get(CONFIG)!)
    expect(doc.getIn(['database', 'store'])).toBe('sqlite')
    expect(doc.getIn(['database', 'url'])).toBeUndefined()
    const said = lines(h.logged).join('\n')
    expect(said).toMatch(/new, empty/)
    expect(said).toMatch(/nothing was copied/)
    expect(said).not.toContain('secret')
  })

  it('a store that answers is asked about again with itself as the default, and the same answer writes nothing', async () => {
    const h = harness()
    h.machineFiles.set(CONFIG, `database:\n  store: postgres\n  url: ${URL}\n`)
    const before = h.machineFiles.get(CONFIG)
    h.world.ask = async (prompt) => {
      h.asked.push(prompt)
      return /Postgres URL for the log/.test(prompt) ? '' : null
    }
    await initCommand(flagsFromArgv([]), h.world)
    expect(h.asked.some((p) => /Postgres URL for the log/.test(p))).toBe(true)
    expect(h.asked.find((p) => /Postgres URL for the log/.test(p))).not.toContain('secret')
    expect(h.machineFiles.get(CONFIG)).toBe(before)
    expect(lines(h.logged).join('\n')).not.toMatch(/new, empty/)
  })

  it('a configured Postgres that does not answer stays the default: Enter checks it again and writes nothing', async () => {
    const h = harness()
    h.machineFiles.set(CONFIG, `database:\n  store: postgres\n  url: ${URL}\n`)
    const before = h.machineFiles.get(CONFIG)
    h.world.database = () => Effect.succeed({ ok: false as const, why: 'connection refused' })
    let answered = 0
    h.world.ask = async (prompt) => {
      h.asked.push(prompt)
      // Enter once: the default is checked again and refused, so the question would come back — it is left there.
      if (!/Postgres URL for the log/.test(prompt)) return null
      if (answered++ > 0) throw new Error('asked again')
      return ''
    }
    await initCommand(flagsFromArgv([]), h.world).catch(() => 1)
    expect(h.asked.find((p) => /Postgres URL for the log/.test(p))).toContain('empty keeps')
    expect(h.machineFiles.get(CONFIG)).toBe(before)
    const doc = parseDocument(h.machineFiles.get(CONFIG)!)
    expect(doc.getIn(['database', 'store'])).toBe('postgres')
    expect(doc.getIn(['database', 'url'])).toBe(URL)
  })

  it('--defaults keeps a store that answers, and takes the system default for what was never written', async () => {
    const h = harness()
    h.machineFiles.set(CONFIG, `database:\n  store: postgres\n  url: ${URL}\n`)
    const before = h.machineFiles.get(CONFIG)
    h.world.ask = async (prompt) => {
      h.asked.push(prompt)
      return null
    }
    await initCommand(flagsFromArgv(['--defaults']), h.world)
    expect(h.asked.some((p) => /Postgres URL for the log/.test(p))).toBe(false)
    // The store is kept as it was; the keys that were never written are, with the system's defaults.
    const doc = parseDocument(h.machineFiles.get(CONFIG)!)
    expect(doc.getIn(['database', 'url'])).toBe(URL)
    expect(doc.getIn(['limits', 'day_usd'])).toBe(100)
    expect(doc.getIn(['github', 'auth'])).toBe('none')
    expect(before).not.toContain('limits')
  })

  it('with postgres configured, the prompt names `sqlite` as the way to SQLite, and the password is in no default the front end draws', async () => {
    const h = harness()
    h.machineFiles.set(CONFIG, `database:\n  store: postgres\n  url: ${URL}\n`)
    const shapes: { message: string; defaultValue: string }[] = []
    h.world.ask = async (prompt, shape) => {
      h.asked.push(prompt)
      if (/Postgres URL for the log/.test(prompt) && shape !== undefined) shapes.push(shape)
      return /Postgres URL for the log/.test(prompt) ? 'sqlite' : null
    }
    await initCommand(flagsFromArgv([]), h.world)
    expect(shapes).toHaveLength(1)
    expect(JSON.stringify(shapes)).not.toContain(':secret@')
    expect(shapes[0]).toMatchObject({ secret: true })
    expect(shapes[0]!.defaultValue).toBe('')
    expect(shapes[0]!.message).toContain('sqlite')
    expect(parseDocument(h.machineFiles.get(CONFIG)!).getIn(['database', 'store'])).toBe('sqlite')
    expect(parseDocument(h.machineFiles.get(CONFIG)!).getIn(['database', 'url'])).toBeUndefined()
  })
})

describe('lingtai init --github <owner>/<repo> runs the path lingtai add runs (#1497)', () => {
  const ARGS = [
    '--github',
    'acme/widgets',
    '--store',
    'sqlite',
    '--github-auth',
    'gh',
    '--day-usd',
    '100',
    '--mode',
    'solo',
    '--main',
    'main',
    '--install',
    'none',
    '--build',
    'none',
  ]
  const registered = {
    project: 'widgets',
    owner: 'acme',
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
  }

  function githubInit() {
    const h = harness({ ghStatus: { ok: true, login: 'sam', scopes: ['repo', 'workflow'] } })
    h.machineFiles.set(`${HOME}/config.yml`, 'github:\n  auth: gh\n')
    const prompts: string[] = []
    const added: unknown[] = []
    const labelled: string[] = []
    h.world.githubProject = {
      deps: {
        check: () => Effect.succeed(null),
        auth: () => 'gh',
        discussAgents: fakeDiscussAgents(),
        interactive: () => true,
        ghAccess: () => Effect.succeed({ login: 'sam', defaultBranch: 'main' }),
        picker: () => Effect.succeed({ installations: [], installUrl: null }),
        reader: () =>
          Effect.succeed({
            has: (path: string) => Effect.succeed(path === 'pnpm-lock.yaml'),
            read: () => Effect.succeed(null),
          }),
        ask: async (prompt) => {
          prompts.push(prompt)
          return ''
        },
        runtimes: () => Effect.succeed([signedIn('claude-code')]),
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
      },
      labels: () =>
        Effect.succeed({
          createLabel: async (name: string) => {
            labelled.push(name)
            return 'created' as const
          },
        }),
      add: () => {
        added.push(1)
        return Effect.succeed({ ok: true, updated: false, warnings: [], reach: { kind: 'gh', login: 'sam' } } as const)
      },
    }
    return { ...h, prompts, added, labelled }
  }

  it('a first run adds the project, draws init’s card and closes on the project’s steps', async () => {
    const h = githubInit()
    expect(await initCommand(flagsFromArgv(ARGS), h.world)).toBe(0)
    expect(h.added).toHaveLength(1)
    expect(h.labelled).toContain('lingtai:hold')
    const text = lines(h.logged).join('\n')
    expect(text).toMatch(/^init {2}widgets/m)
    expect(text).toMatch(/code\s+acme\/widgets {2}github/)
    // The machine's ceiling is on the project's card as well: `--day-usd 100` is in ARGS.
    expect(text).toMatch(/spend\s.*100/)
  })

  it('a rerun asks the prompts the first run asked, and with nothing changed registers nothing', async () => {
    const h = githubInit()
    expect(await initCommand(flagsFromArgv(ARGS), h.world)).toBe(0)
    const first = [...h.prompts]
    const events = await h.store.readAll(0n, 1000)
    h.prompts.length = 0
    h.added.length = 0
    h.world.projects = liftPort(async () => [registered as never])
    expect(await initCommand(flagsFromArgv(ARGS), h.world)).toBe(0)
    expect(h.prompts).toEqual(first)
    expect(h.added).toEqual([])
    expect(await h.store.readAll(0n, 1000)).toEqual(events)
    expect(lines(h.logged).join('\n')).toMatch(/^init {2}widgets {2}unchanged$/m)
  })

  it('--github beside --local names two projects and writes nothing', async () => {
    const h = githubInit()
    expect(await initCommand(flagsFromArgv([...ARGS, '--local', '/repo']), h.world)).toBe(1)
    expect(lines(h.logged).join('\n')).toContain('name two different projects')
    expect(h.added).toEqual([])
  })
})

describe('lingtai init asks the machine list from the top on every run (#1522)', () => {
  const CONFIG = '/nonexistent/.lingtai/config.yml'
  const READY: GhStatus = { ok: true, login: 'steven', scopes: ['repo', 'workflow'] }
  const MACHINE = /Postgres URL for the log|signed in as steven|most one day may spend/

  /** Enter at each machine question; `github` at the project question. */
  const enter = (h: Harness, seen: { message: string; defaultValue: string }[]) => {
    h.world.ask = async (prompt, shape) => {
      const message = shape?.message ?? prompt
      h.asked.push(message)
      if (MACHINE.test(message)) seen.push({ message, defaultValue: shape?.defaultValue ?? '' })
      return /a GitHub project/.test(message) ? 'github' : ''
    }
  }

  it('a second run asks the same machine questions in the same order, each defaulting to the first run’s answer, and writes nothing', async () => {
    const h = harness({ ghStatus: READY })
    const first: { message: string; defaultValue: string }[] = []
    enter(h, first)
    expect(await initCommand(flagsFromArgv([]), h.world)).toBe(0)
    const written = h.machineFiles.get(CONFIG)!
    const doc = parseDocument(written)
    expect(doc.getIn(['database', 'store'])).toBe('sqlite')
    expect(doc.getIn(['github', 'auth'])).toBe('gh')
    expect(doc.getIn(['limits', 'day_usd'])).toBe(100)
    const writes = h.machineWrites

    const second: { message: string; defaultValue: string }[] = []
    enter(h, second)
    expect(await initCommand(flagsFromArgv([]), h.world)).toBe(0)
    expect(second.map((q) => q.message.slice(0, 20))).toEqual(first.map((q) => q.message.slice(0, 20)))
    expect(first).toHaveLength(3)
    // The default of each is the value the first run left in force.
    expect(second.map((q) => q.defaultValue)).toEqual(['', 'gh', '100'])
    expect(h.machineFiles.get(CONFIG)).toBe(written)
    expect(h.machineWrites).toBe(writes)
  })

  it('a rerun answering app with no App configured does not write github.auth, and reaches the App step', async () => {
    const h = harness({ ghStatus: READY })
    h.machineFiles.set(CONFIG, 'database:\n  store: sqlite\ngithub:\n  auth: gh\nlimits:\n  day_usd: 100\n')
    h.world.pressed = signalPort(async () => {})
    h.world.appeared = signalPort(
      (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
    )
    h.world.ask = async (prompt, shape) => {
      const message = shape?.message ?? prompt
      return /a GitHub project/.test(message) ? 'github' : /the GitHub App now/.test(message) ? 'create' : ''
    }
    const code = await initCommand(flagsFromArgv(['--github-auth', 'app']), h.world)
    expect(code).toBe(0)
    expect(parseDocument(h.machineFiles.get(CONFIG)!).getIn(['github', 'auth'])).toBe('gh')
    expect(h.calls.board).toBe(1)
  })

  it('a rerun on a machine with projects answering app with no App configured reaches the App step, without --project', async () => {
    const h = harness({ ghStatus: READY })
    h.machineFiles.set(CONFIG, 'database:\n  store: sqlite\ngithub:\n  auth: gh\nlimits:\n  day_usd: 100\n')
    h.world.projects = liftPort(async () => [{ project: 'repo', name: 'repo', owner: null, removed: null }] as never)
    h.world.pressed = signalPort(async () => {})
    h.world.appeared = signalPort(
      (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
    )
    h.world.ask = async (prompt, shape) => {
      const message = shape?.message ?? prompt
      return /the GitHub App now/.test(message) ? 'create' : ''
    }
    const code = await initCommand(flagsFromArgv(['--github-auth', 'app']), h.world)
    expect(code).toBe(0)
    expect(lines(h.logged).join('\n')).not.toContain('init --project github')
    expect(h.calls.board).toBe(1)
  })

  it('--github-auth none with --project local on a machine with an App asks the local project, which it is not refused', async () => {
    const h = harness({
      gitPlan: {
        '/repo::rev-parse --show-toplevel': { ok: true, stdout: '/repo\n', stderr: '' },
        '/repo::rev-parse --verify refs/heads/lingtai-base^{commit}': { ok: true, stdout: 'abc123f\n', stderr: '' },
        '/repo::rev-parse --verify refs/heads/main^{commit}': { ok: true, stdout: 'abc123f\n', stderr: '' },
      },
      app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' } as never,
    })
    h.world.cwd = '/repo'
    h.world.ask = async (prompt, shape) => (/director/i.test(shape?.message ?? prompt) ? '/repo' : '')
    const code = await initCommand(
      flagsFromArgv([
        '--store',
        'sqlite',
        '--day-usd',
        '100',
        '--github-auth',
        'none',
        '--project',
        'local',
        '--defaults',
        '--mode',
        'solo',
        '--install',
        'none',
      ]),
      h.world,
    )
    expect(lines(h.logged).join('\n')).not.toContain('but a GitHub App is already configured')
    expect(code).toBe(0)
    expect(parseDocument(h.machineFiles.get(CONFIG)!).getIn(['github', 'auth'])).toBe('none')
  })

  it('--defaults writes limits.day_usd: 100; --day-usd none removes it; --day-usd 0 is refused by name and nothing is written', async () => {
    const h = harness()
    h.machineFiles.set(CONFIG, 'database:\n  store: sqlite\ngithub:\n  auth: none\n')
    await initCommand(flagsFromArgv(['--defaults']), h.world)
    expect(parseDocument(h.machineFiles.get(CONFIG)!).getIn(['limits', 'day_usd'])).toBe(100)

    await initCommand(flagsFromArgv(['--day-usd', 'none', '--defaults']), h.world)
    expect(h.machineFiles.get(CONFIG)).not.toContain('limits')

    const refused = harness()
    refused.machineFiles.set(CONFIG, 'database:\n  store: sqlite\ngithub:\n  auth: none\n')
    const before = refused.machineFiles.get(CONFIG)
    expect(
      await initCommand(flagsFromArgv(['--day-usd', '0', '--github-auth', 'none', '--store', 'sqlite']), refused.world),
    ).toBe(1)
    expect(lines(refused.logged).join('\n')).toContain('0 is not a positive number of dollars')
    expect(refused.machineFiles.get(CONFIG)).toBe(before)
  })

  it('with no terminal and no flags a rerun keeps every machine value and writes nothing; a first run writes sqlite and 100', async () => {
    const first = harness()
    first.world.interactive = false
    first.world.ask = async () => {
      throw new Error('asked without a terminal')
    }
    expect(await initCommand(flagsFromArgv(['--project', 'github']), first.world)).not.toBe(2)
    const doc = parseDocument(first.machineFiles.get(CONFIG)!)
    expect(doc.getIn(['database', 'store'])).toBe('sqlite')
    expect(doc.getIn(['limits', 'day_usd'])).toBe(100)
    expect(doc.getIn(['github', 'auth'])).toBe('none')

    const again = harness()
    again.machineFiles.set(CONFIG, first.machineFiles.get(CONFIG)!)
    again.world.interactive = false
    again.world.ask = first.world.ask
    await initCommand(flagsFromArgv(['--project', 'github']), again.world)
    expect(again.machineFiles.get(CONFIG)).toBe(first.machineFiles.get(CONFIG))
    expect(again.machineWrites).toBe(0)
  })

  it('--github-auth none writes github.auth: none, and a rerun taking the default writes nothing', async () => {
    const h = harness()
    h.world.ask = async () => ''
    await initCommand(
      flagsFromArgv(['--store', 'sqlite', '--day-usd', '100', '--github-auth', 'none', '--project', 'github']),
      h.world,
    )
    expect(parseDocument(h.machineFiles.get(CONFIG)!).getIn(['github', 'auth'])).toBe('none')
    const written = h.machineFiles.get(CONFIG)
    const writes = h.machineWrites
    h.world.interactive = false
    await initCommand(flagsFromArgv(['--store', 'sqlite', '--project', 'github']), h.world)
    expect(h.machineFiles.get(CONFIG)).toBe(written)
    expect(h.machineWrites).toBe(writes)
  })

  it('exported LINGTAI_LIMITS_DAY_USD and LINGTAI_GITHUB_AUTH are not asked and not written', async () => {
    const h = harness()
    h.world.env = { ...ENV, LINGTAI_LIMITS_DAY_USD: '50', LINGTAI_GITHUB_AUTH: 'none' }
    const seen: string[] = []
    h.world.ask = async (prompt, shape) => {
      seen.push(shape?.message ?? prompt)
      return /a GitHub project/.test(shape?.message ?? prompt) ? 'github' : ''
    }
    await initCommand(flagsFromArgv([]), h.world)
    expect(seen.some((m) => /most one day may spend/.test(m))).toBe(false)
    expect(seen.some((m) => /signed in as|GitHub App of its own/.test(m))).toBe(false)
    const file = h.machineFiles.get(CONFIG) ?? ''
    expect(file).not.toContain('limits')
    expect(file).not.toContain('github')
    expect(lines(h.logged).join('\n')).toContain('from the environment')
  })
})

describe('init leaves a removed project out of the projects it lists (#1930)', () => {
  const removed = { by: 'human:me', archive: 'removed/widgets', seq: 4n, at: new Date('2026-12-01T10:00:00Z') }

  const initOver = async (projects: unknown[]) => {
    const { world, logged } = harness({ gitPlan: {}, cwd: '/work/clone' })
    world.projects = liftPort(async () => projects as never)
    world.interactive = false
    await initCommand(flagsFromArgv(['--store', 'sqlite']), world)
    return lines(logged).join('\n')
  }

  it('a machine whose only project was removed is treated as one with no projects', async () => {
    const out = await initOver([{ project: 'widgets', owner: 'acme', removed }])
    expect(out).toBe(await initOver([]))
    expect(out).not.toContain('widgets')
  })

  it('a live project beside a removed one is the only one named', async () => {
    const out = await initOver([
      { project: 'widgets', owner: 'acme', removed },
      { project: 'gadgets', owner: 'acme', removed: null },
    ])
    expect(out).toContain('acme/gadgets')
    expect(out).not.toContain('widgets')
  })
})
