import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { ProjectState } from '@lingtai/domain'
import { storeChoice } from '@lingtai/env'
import { recipePath, ProjectFiles } from '@lingtai/project'
import { type RecipeFiles } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type GitResult, pathExistsEffect } from '../src/first-project.ts'
import { type AppCheck, type RuntimeFound, configPath, initCommandEffect, liveMachine, redact } from '../src/init.ts'
import { flagsFromArgv } from '../test/flags.ts'
import { type InitTestWorld, liftInitWorld } from '../test/init-world.ts'

/** `initCommandEffect`, run to its exit code, the way every test here awaited `initCommand`. */
const initCommand = (args: Parameters<typeof initCommandEffect>[0], w: InitTestWorld): Promise<number> =>
  Effect.runPromise(initCommandEffect(args, w).pipe(Effect.provideService(ProjectFiles, w.files)))

/**
 * `lingtai init` (#186), against a world with no database, GitHub, runtime or
 * browser in it — what each would have said is scripted, and what init asked
 * and wrote is recorded. `LINGTAI_HOME` is a directory of the test's own, so
 * `config.yml` is real and the resume is read back from a real file.
 */

const URL_ = 'postgresql://me:secret@db.example:5432/lingtai'
// Once the App exists, init writes `github.auth` beside whatever the store wrote (first-project.ts).
const GITHUB_APP = 'github:\n  auth: app\n'

/**
 * What git is asked about `--local /repo --main main`: the toplevel, the
 * origin, and that `refs/heads/main` resolves (first-project.ts checks the
 * given base as a local branch, not as `main^{commit}`).
 */
const LOCAL_REPO_GIT = {
  '/repo::remote': { ok: true, stdout: 'origin\n', stderr: '' },
  '/repo::rev-parse --show-toplevel': { ok: true, stdout: '/repo\n', stderr: '' },
  '/repo::remote get-url origin': { ok: true, stdout: 'https://github.com/acme/widget.git\n', stderr: '' },
  '/repo::rev-parse --verify refs/heads/main^{commit}': { ok: true, stdout: 'abc123f\n', stderr: '' },
}

/**
 * Every project-list question on the local branch, answered by flag
 * rather than scripted through `ask()` — this suite's own `ask` only
 * recognises the project, App, database and kinds questions (#431 fix
 * round, finding 1), and base is `main` in every test that uses this. Solo,
 * because these tests land on `main` (--land main); the team/solo question
 * is 3b80a64d9's and a team project lands on its personal branch (0130 §1).
 */
const PROJECT_FLAGS = [
  '--mode',
  'solo',
  '--agent',
  'claude-code',
  '--model',
  '',
  '--reviewer',
  'none',
  '--install',
  'none',
  '--build',
  'none',
  '--land',
  'main',
  '--refusal-fixes',
  '0',
  '--conflict-resolutions',
  '0',
  '--wall',
  '30m',
  '--budget',
  'none',
  '--claude-token',
  'skip',
]

/** A step a Ctrl+C can land in. Each is a call into the world that has not returned. */
const STEPS = ['git', 'runtimes', 'ask:database', 'database', 'app', 'board', 'open', 'appeared'] as const
type Step = (typeof STEPS)[number]

class Interrupted extends Error {}

interface Script {
  runtimes?: RuntimeFound[]
  /** Answers, in order, to whichever questions are asked. */
  answers?: (string | null)[]
  /** URLs that connect. Anything else does not. */
  answering?: string[]
  /** Added to the environment init reads — a `LINGTAI_DATABASE_URL` is the exported one. */
  env?: NodeJS.ProcessEnv
  app?: AppCheck
  git?: string | null
  board?: { url: string } | { refused: string }
  /** A board already up on the port. Its port is then taken, so starting another is refused. */
  running?: string
  /** Throw from this step, once — the Ctrl+C. */
  interruptAt?: Step
  /**
   * The project kind question's answer, when no App is configured (#393).
   * Defaults to `github`; `null` is a world with nobody at its terminal for
   * this question alone, same as an empty `answers` queue is for the database
   * one — `ask` returns `null` for it exactly as `liveInitWorld`'s does without
   * a TTY.
   */
  project?: 'github' | 'local' | null
  /** The App question's answer, when the project is `github` (#393). Defaults to `create`; `null` is the same no-terminal world, for this question alone. */
  appAnswer?: 'create' | 'skip' | null
  /** The machine's GitHub answer; registered-project tests can keep GitHub disabled without starting App setup. */
  githubAuth?: 'app' | 'none'
  /**
   * The local branch's own seams (#394) — never reached unless a test asks
   * for `--local`/`--project local` explicitly, since every other test here
   * answers the project question `github` by default.
   */
  projects?: ProjectState[]
  gitPlan?: Record<string, GitResult>
  files?: Record<string, string>
  registerLocal?: (payload: { project: string; base: string }) => Promise<string>
  /** `InitWorld.doctor` (#434) — a fixed report unless a test names its own. */
  doctor?: string
}

interface Recorded {
  lines: string[]
  asked: string[]
  connected: string[]
  opened: string[]
  boards: number
  /** Calls made to ask the App whether it answers. */
  apps: number
  /** Calls made to wait for the App to appear through the board's manifest flow. */
  appeared: number
  /** Every call to `registerLocal` — the local branch's claim that it registers (#394 finding 10). */
  registered: { project: string; base: string }[]
}

/** The database's state survives between runs, as a real one would: tables made once are there the next time. */
function database() {
  return { created: false }
}

function world(home: string, script: Script, db = database()): { world: InitTestWorld; seen: Recorded } {
  const seen: Recorded = {
    lines: [],
    asked: [],
    connected: [],
    opened: [],
    boards: 0,
    apps: 0,
    appeared: 0,
    registered: [],
  }
  const answers = [...(script.answers ?? [])]
  let interrupt = script.interruptAt
  const step = (name: Step) => {
    if (interrupt === name) {
      interrupt = undefined
      throw new Interrupted(`ctrl-c during ${name}`)
    }
  }
  return {
    seen,
    world: liftInitWorld({
      env: { LINGTAI_HOME: home, ...script.env },
      // The real one, over `node:fs` (#435) — `config.yml` is a real file
      // here (this file's own header), and the test fixture must read and
      // write the one `initCommand` itself does, not a second implementation.
      machine: liveMachine(),
      log: (line) => seen.lines.push(line),
      ask: async (question) => {
        // The project and App questions (#393) are answered directly from the
        // script, never through the `answers` queue and never recorded as a
        // step: the Ctrl+C matrix below is about the database question alone.
        // `??` would treat an explicit `null` the same as "not given" and hand
        // back the default — so a test asking for a true no-terminal world on
        // one of these questions checks for `undefined` instead.
        if (/a GitHub project/.test(question)) return script.project === undefined ? 'github' : script.project
        if (/the GitHub App now/.test(question)) return script.appAnswer === undefined ? 'create' : script.appAnswer
        // #396's kinds question, asked on the local branch alongside the
        // directory and base branch questions — answered with its own
        // default, same as those, since nothing here is about which labels
        // are work.
        if (/which labels are work/.test(question)) return ''
        // #710's GitHub-access question, asked before the database one. The
        // world's `ghStatus` is never ready, so `app` is the one answer that
        // carries on to the App question these tests were written against.
        if (/a GitHub App of its own/.test(question)) return script.githubAuth ?? 'app'
        // These tests exercise the store, not the ceiling. Keep it absent so exact file assertions still
        // prove what the store and App wrote; the machine-list unit tests cover the default of $100.
        if (/the most one day may spend/.test(question)) return 'none'
        // The list switch takes later defaults; its individual questions are answered by flags below.
        if (/use this setup/.test(question)) return ''
        // The store is the one question init asks about the database: the agent is each recipe's (#372).
        const which: Step = 'ask:database'
        expect(question).toMatch(/Postgres/)
        seen.asked.push(which)
        step(which)
        return answers.length > 0 ? answers.shift()! : null
      },
      git: async () => {
        step('git')
        return script.git === undefined ? 'git version 2.50.0' : script.git
      },
      runtimes: async () => {
        step('runtimes')
        return script.runtimes ?? [signedIn('claude-code'), notInstalled('codex')]
      },
      // The project list's questions are answered by flag instead —
      // `PROJECT_FLAGS` — rather than scripted here: this suite's `ask`
      // only recognises the project, App, database and kinds questions.
      // `/repo` is the repository `LOCAL_REPO_GIT` plans git for; it is not on
      // this machine, and `--local` refuses a directory that is not.
      exists: async (path) => path === '/repo' || Effect.runPromise(pathExistsEffect(path)),
      setupReader: () => ({ has: () => Effect.succeed(false), read: () => Effect.succeed(null) }),
      database: async (url) => {
        seen.connected.push(url)
        if (!(script.answering ?? [URL_]).includes(url)) return { ok: false, why: 'connection refused' }
        step('database')
        if (db.created) return { ok: true, schema: { created: false, repaired: [] } }
        db.created = true
        return { ok: true, schema: { created: true, applied: ['Create table "events"'] } }
      },
      ghStatus: async () => ({ ok: false, reason: 'missing', detail: 'gh is not installed' }),
      app: async () => {
        step('app')
        seen.apps++
        return script.app ?? { configured: false }
      },
      appeared: async (_signal) => {
        step('appeared')
        seen.appeared++
        return { slug: 'lingtai-me', owner: 'me' }
      },
      // Never resolves at a terminal with nobody at it — only on the signal
      // the race's winner aborts it with, exactly as `liveInitWorld`'s does
      // with no TTY.
      pressed: (signal) => new Promise((resolve) => signal.addEventListener('abort', () => resolve(), { once: true })),
      boardAt: async () => script.running ?? null,
      board: async () => {
        step('board')
        seen.boards++
        if (script.running !== undefined) return { refused: '127.0.0.1:3200 is already in use' }
        return script.board ?? { url: 'http://127.0.0.1:3200' }
      },
      open: async (url) => {
        step('open')
        seen.opened.push(url)
        return true
      },
      runGit: async (dir, gitArgs) => {
        const found = (script.gitPlan ?? {})[`${dir}::${gitArgs.join(' ')}`]
        if (found === undefined) throw new Error(`unplanned git call: ${dir}::${gitArgs.join(' ')}`)
        return found
      },
      projects: async () => script.projects ?? [],
      files: (() => {
        const store = new Map(Object.entries(script.files ?? {}))
        return {
          read: async (p) => store.get(p) ?? null,
          replace: async (p, text) => {
            store.set(p, text)
          },
        }
      })() as RecipeFiles,
      signedIn: async () => ['claude-code'] as never[],
      registerLocal: async (payload) => {
        seen.registered.push({ project: payload.project, base: payload.base })
        const line = await (script.registerLocal ?? (async (p) => `added ${p.project}`))({
          project: payload.project,
          base: payload.base,
        })
        return { line, updated: false }
      },
      history: async () => [],
      cwd: '/elsewhere',
      doctor: async () => ({
        report: { ok: 0, notChecked: 0, deferred: 0 },
        toFix: { problems: 0, warnings: 0 },
        blocks: script.doctor ?? 'doctor: 0 ok, 0 not checked here, 0 not implemented yet, 0 failed',
      }),
    }),
  }
}

function signedIn(id: RuntimeFound['id']): RuntimeFound {
  return { id, state: 'signed-in', signedIn: true, detail: 'signed in via claude.ai' }
}
function notInstalled(id: RuntimeFound['id']): RuntimeFound {
  return { id, state: 'not-installed', signedIn: false, detail: `spawn ${id} ENOENT` }
}

function freshHome(): string {
  return join(mkdtempSync(join(tmpdir(), 'lingtai-init-')), '.lingtai')
}

/**
 * One row of the card's `this machine` group (`setup-card.ts`): the text after
 * its label, colour stripped. Rows are matched by label at the start of the
 * line, never by a fragment that could appear anywhere in the output.
 */
function cardRow(lines: readonly string[], label: string): string | undefined {
  // eslint-disable-next-line no-control-regex
  const plain = lines.flatMap((l) => l.replace(/\u001b\[[0-9;]*m/g, '').split('\n'))
  // The card is drawn last; a progress line before it can open with the same word.
  const row = plain.map((l) => l.trimStart()).findLast((l) => l.startsWith(`${label} `))
  return row?.slice(label.length).trim()
}

function config(home: string): string | null {
  const path = configPath({ LINGTAI_HOME: home })
  return existsSync(path) ? readFileSync(path, 'utf8') : null
}

describe('lingtai init (#186)', () => {
  it("on a machine with nothing, ends with a browser open on the wizard's first screen", async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, { answers: [URL_] })

    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)

    expect(config(home)).toBe(`database:\n  store: postgres\n  url: ${URL_}\n${GITHUB_APP}`)
    expect(statSync(configPath({ LINGTAI_HOME: home })).mode & 0o777).toBe(0o600)
    expect(seen.opened).toEqual(['http://127.0.0.1:3200/setup/github-app'])
    expect(seen.lines.join('\n')).toContain('lingtai-me, owned by me — it answered')
    // The password is not printed anywhere.
    expect(seen.lines.join('\n')).not.toContain('secret')
  })

  it('a directory registered with --local never calls appeared or opens a browser, and exits 0 (#394)', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, {
      answers: [URL_],
      gitPlan: LOCAL_REPO_GIT,
    })
    expect(await initCommand(flagsFromArgv(['--local', '/repo', '--main', 'main', ...PROJECT_FLAGS]), w)).toBe(0)
    expect(seen.opened).toEqual([])
    expect(seen.appeared).toBe(0)
    expect(seen.lines.join('\n')).toMatch(/init {2}repo/)
  })

  it('--base on a first --local run is refused by name, and nothing is registered (13a4060)', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, { answers: [URL_], gitPlan: LOCAL_REPO_GIT })
    const code = await initCommand(flagsFromArgv(['--local', '/repo', '--base', 'main', ...PROJECT_FLAGS]), w)
    expect(code).not.toBe(0)
    expect(seen.lines.join('\n')).toContain('--base is now --main: pass --main main')
    expect(seen.registered).toEqual([])
  })

  it('a local project, once registered, is listed on a re-run rather than asked about again (#394)', async () => {
    const home = freshHome()
    const git = LOCAL_REPO_GIT
    const first = world(home, { answers: [URL_], gitPlan: git })
    expect(
      await initCommand(flagsFromArgv(['--local', '/repo', '--main', 'main', ...PROJECT_FLAGS]), first.world),
    ).toBe(0)

    // The first run actually registered the directory — not just printed a
    // line claiming to (#394 finding 10): `registerLocal` is the record, and
    // nothing here checked that the local branch ever calls it.
    expect(first.seen.registered).toEqual([{ project: 'repo', base: 'main' }])

    // No --project, --local or --github and no terminal: with the directory
    // already registered, the question is not asked again — it is listed.
    const registered: ProjectState = {
      project: 'repo',
      owner: null,
      base: 'main',
      configHash: 'hash',
      fromSha: 'abc123f',
      refused: null,
      paused: null,
      removed: null,
      recipe: null,
      sandboxObserved: null,
      highestPr: null,
      hosted: new Map(),
      version: 1,
      lastSeq: 1n,
    }
    // Each world keeps its own files, so the recipe the first run wrote is
    // handed on: its `repo.remote` is what marks the project local (#394's review).
    const second = world(home, {
      answers: [''],
      githubAuth: 'none',
      projects: [registered],
      files: { [recipePath('repo', home)]: 'repo:\n  remote: git@github.com:acme/repo.git\n' },
    })
    expect(await initCommand(flagsFromArgv([]), second.world)).toBe(0)
    expect(second.seen.lines.join('\n')).toContain('repo — local, git@github.com:acme/repo.git')
    expect(second.seen.lines.join('\n')).toContain('lingtai add asks GitHub-or-directory')
    // A re-run asks the store question again, the store it has as the default (0125 §6).
    expect(second.seen.asked).toEqual(['ask:database'])
  })

  it('a machine with a project already registered starts no board when the App is not configured, rather than stopping at the list (#394, #434)', async () => {
    const home = freshHome()
    const registered: ProjectState = {
      project: 'widget',
      owner: null,
      base: 'main',
      configHash: 'hash',
      fromSha: 'sha',
      refused: null,
      paused: null,
      removed: null,
      recipe: null,
      sandboxObserved: null,
      highestPr: null,
      hosted: new Map(),
      version: 1,
      lastSeq: 1n,
    }
    // No App is configured and no wizard follows the listing, so nothing
    // here ever asks for a board's URL — #434 makes the start lazy.
    const { world: w, seen } = world(home, { answers: [URL_], githubAuth: 'none', projects: [registered] })
    expect(await initCommand(flagsFromArgv(['--port', '17900']), w)).toBe(0)
    expect(seen.boards).toBe(0)
    expect(seen.lines.join('\n')).toContain('widget — owner not recorded')
    expect(seen.lines.join('\n')).toContain('no board was started')
  })

  it('--kinds or --tickets on a machine with a project already registered is refused rather than silently discarded (#396 fix round, finding 3)', async () => {
    const home = freshHome()
    const registered: ProjectState = {
      project: 'widget',
      owner: null,
      base: 'main',
      configHash: 'hash',
      fromSha: 'sha',
      refused: null,
      paused: null,
      removed: null,
      recipe: null,
      sandboxObserved: null,
      highestPr: null,
      hosted: new Map(),
      version: 1,
      lastSeq: 1n,
    }
    const { world: withKinds, seen: seenKinds } = world(home, {
      answers: [URL_],
      githubAuth: 'none',
      projects: [registered],
    })
    expect(await initCommand(flagsFromArgv(['--kinds', 'bug,documentation']), withKinds)).toBe(1)
    expect(seenKinds.lines.join('\n')).toContain('--kinds bug,documentation')
    expect(seenKinds.boards).toBe(0)

    const { world: withTickets, seen: seenTickets } = world(home, {
      answers: [''],
      githubAuth: 'none',
      projects: [registered],
    })
    expect(await initCommand(flagsFromArgv(['--tickets', 'db']), withTickets)).toBe(1)
    expect(seenTickets.lines.join('\n')).toContain('--tickets db')
    expect(seenTickets.boards).toBe(0)
  })

  it("askRecipe's own flags on a machine with a project already registered are refused rather than silently discarded (#431 fix round, finding 1)", async () => {
    const home = freshHome()
    const registered: ProjectState = {
      project: 'widget',
      owner: null,
      base: 'main',
      configHash: 'hash',
      fromSha: 'sha',
      refused: null,
      paused: null,
      removed: null,
      recipe: null,
      sandboxObserved: null,
      highestPr: null,
      hosted: new Map(),
      version: 1,
      lastSeq: 1n,
    }
    const { world: w, seen } = world(home, { answers: [URL_], githubAuth: 'none', projects: [registered] })
    expect(
      await initCommand(flagsFromArgv(['--refusal-fixes', '3', '--agent', 'claude-code', '--budget', '9']), w),
    ).toBe(1)
    expect(seen.lines.join('\n')).toContain('--agent claude-code')
    expect(seen.boards).toBe(0)
  })

  it('--project local --github-app create is refused rather than silently creating no App and saying nothing (#393)', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, { answers: [URL_], project: 'local' })
    expect(
      await initCommand(flagsFromArgv(['--store', 'sqlite', '--project', 'local', '--github-app', 'create']), w),
    ).toBe(1)
    expect(seen.lines.at(-1)).toContain('--github-app create')
    expect(seen.opened).toEqual([])
    expect(config(home)).not.toContain('project')
  })

  it('a skipped App opens no browser, at once, with the come-back line, and exits 0 (#393)', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, { answers: [URL_], appAnswer: 'skip' })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
    expect(seen.opened).toEqual([])
    expect(seen.lines.join('\n')).toContain('not created (skipped)')
    expect(seen.lines.join('\n')).toContain('run lingtai init again')
  })

  it('opens the repository picker instead when the App already answers', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, {
      answers: [URL_],
      app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' },
    })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
    expect(seen.opened).toEqual(['http://127.0.0.1:3200/setup/repository'])
  })

  it('refuses --project when a GitHub App is already configured, rather than silently ignoring it (#393)', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, {
      answers: [URL_],
      app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' },
    })
    expect(await initCommand(flagsFromArgv(['--project', 'local']), w)).toBe(1)
    expect(seen.lines.at(-1)).toContain('--project local')
    expect(seen.opened).toEqual([])
  })

  it('refuses --github-app create when a GitHub App is already configured, rather than silently ignoring it (#393)', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, {
      answers: [URL_],
      app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' },
    })
    expect(await initCommand(flagsFromArgv(['--github-app', 'create']), w)).toBe(1)
    expect(seen.lines.at(-1)).toContain('--github-app create')
    expect(seen.opened).toEqual([])
  })

  it('--github-app skip is accepted when a GitHub App is already configured — it asks for exactly what the machine already does (#393)', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, {
      answers: [URL_],
      app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' },
    })
    expect(await initCommand(flagsFromArgv(['--github-app', 'skip']), w)).toBe(0)
    expect(seen.opened).toEqual(['http://127.0.0.1:3200/setup/repository'])
  })

  describe('Ctrl+C at each step, then again: it continues', () => {
    for (const at of STEPS) {
      it(`interrupted during ${at}`, async () => {
        const home = freshHome()
        const db = database()
        // Two signed in, which init no longer asks about: each recipe names its agent (#372).
        const runtimes = [signedIn('claude-code'), signedIn('codex')]

        const first = world(home, { runtimes, answers: [URL_], interruptAt: at }, db)
        await expect(initCommand(flagsFromArgv([]), first.world)).rejects.toThrow(Interrupted)

        // A settled store is asked again with itself as the default (0125 §6): Enter keeps it.
        const settledDatabase = STEPS.indexOf(at) > STEPS.indexOf('database')
        const second = world(home, { runtimes, answers: [settledDatabase ? '' : URL_] }, db)
        expect(await initCommand(flagsFromArgv([]), second.world)).toBe(0)

        expect(config(home)).toBe(`database:\n  store: postgres\n  url: ${URL_}\n${GITHUB_APP}`)
        expect(second.seen.opened).toEqual(['http://127.0.0.1:3200/setup/github-app'])

        // What the first run settled, the second asks again, with the answer as the default.
        expect(second.seen.asked).toContain('ask:database')
      })
    }
  })

  it('writes nothing before the choice it belongs to is made', async () => {
    const home = freshHome()
    const runtimes = [signedIn('claude-code'), signedIn('codex')]

    // Stopped at the database question: no file at all.
    await expect(
      initCommand(flagsFromArgv([]), world(home, { runtimes, interruptAt: 'ask:database' }).world),
    ).rejects.toThrow(Interrupted)
    expect(config(home)).toBeNull()

    // Stopped while connecting: the URL was given and not yet verified.
    await expect(
      initCommand(flagsFromArgv([]), world(home, { runtimes, answers: [URL_], interruptAt: 'database' }).world),
    ).rejects.toThrow(Interrupted)
    expect(config(home)).toBeNull()
  })

  it('verifies each detection rather than assuming it: the database by connecting, the App by a call', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, { answers: [URL_] })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
    const second = world(home, {
      answers: [''],
      app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' },
    })
    expect(await initCommand(flagsFromArgv([]), second.world)).toBe(0)
    // Written by the first run, and still connected to by the second.
    // Twice: the kept store is checked as it is asked about, and again for the card.
    expect(second.seen.connected).toEqual([URL_, URL_])
    expect(seen.connected).toEqual([URL_])
    // The App is asked on every run, and only what the call answered is reported.
    expect(seen.apps).toBe(1)
    expect(second.seen.apps).toBe(1)
    expect(seen.lines.join('\n')).not.toContain('none yet')
    // The App was made by neither run, so the card's `github` row is the whole report.
    expect(cardRow(second.seen.lines, 'github')).toBe('the App lingtai-me')

    // A configured App that does not answer is not reported as answering.
    const failing = world(home, {
      answers: [''],
      app: { configured: true, ok: false, why: '401 Bad credentials' },
    })
    expect(await initCommand(flagsFromArgv([]), failing.world)).toBe(1)
    expect(failing.seen.apps).toBe(1)
    expect(failing.seen.lines.join('\n')).not.toContain('it answered')
  })

  describe('a failure returns to the choice', () => {
    it('a URL that does not connect is not written, and the question is asked again', async () => {
      const home = freshHome()
      const bad = 'postgresql://me:wrong@db.example:5432/lingtai'
      const { world: w, seen } = world(home, { answers: [bad, URL_] })
      expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
      expect(seen.connected).toEqual([bad, URL_])
      expect(seen.asked.filter((q) => q === 'ask:database')).toHaveLength(2)
      expect(config(home)).not.toContain('wrong')
    })

    it('a URL written before the store was (#186) is adopted: verified, and recorded as the choice', async () => {
      const home = freshHome()
      mkdirSync(home, { recursive: true })
      // No `store` key, which is every machine set up before this existed.
      writeFileSync(configPath({ LINGTAI_HOME: home }), `# mine\ndatabase:\n  url: ${URL_}\n`)
      const { world: w, seen } = world(home, { answers: [''] })
      expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
      // Adoption verifies the old URL, then the list asks it again with that URL as the default.
      expect(seen.asked).toEqual(['ask:database'])
      expect(seen.connected).toEqual([URL_, URL_, URL_])
      expect(config(home)).toContain('# mine')
      expect(config(home)).toContain('store: postgres')
      expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ store: 'postgres', url: URL_ })
    })

    it('checks an inherited URL during adoption and the list read, then accepts a replacement', async () => {
      const home = freshHome()
      mkdirSync(home, { recursive: true })
      const gone = 'postgresql://me@gone.example/lingtai'
      writeFileSync(configPath({ LINGTAI_HOME: home }), `database:\n  url: ${gone}\n`)
      const { world: w, seen } = world(home, { answers: [URL_] })
      expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
      expect(seen.connected).toEqual([gone, gone, URL_])
      expect(seen.asked.filter((q) => q === 'ask:database')).toHaveLength(1)
      expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ store: 'postgres', url: URL_ })
    })

    it('a written URL that stopped answering asks again rather than going on', async () => {
      const home = freshHome()
      mkdirSync(home, { recursive: true })
      const gone = 'postgresql://me@gone.example/lingtai'
      writeFileSync(configPath({ LINGTAI_HOME: home }), `# mine\ndatabase:\n  store: postgres\n  url: ${gone}\n`)
      const { world: w, seen } = world(home, { answers: [URL_] })
      expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
      expect(seen.connected).toEqual([gone, URL_])
      expect(config(home)).toContain('# mine')
      expect(config(home)).toContain(URL_)
    })
  })

  /**
   * **Which runtime runs is each recipe's** (`#372`, `#398`), so init asks
   * nothing about it and writes nothing for it, whether or not anything is
   * signed in here — that question is `lingtai add`'s now. A file that
   * still names one at the machine level is refused by name, because every
   * resolve would refuse it next.
   */
  it('asks nothing about the agent, however many runtimes are signed in, and writes none', async () => {
    const home = freshHome()
    const runtimes = [signedIn('claude-code'), signedIn('codex')]
    const { world: w, seen } = world(home, { runtimes, answers: [URL_] })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
    expect(seen.asked).toEqual(['ask:database'])
    expect(config(home)).not.toContain('agent')
  })

  it('asks nothing about the agent when nothing is signed in either', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, {
      runtimes: [notInstalled('claude-code'), notInstalled('codex')],
      answers: [URL_],
    })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
    expect(seen.asked).toEqual(['ask:database'])
    expect(config(home)).not.toContain('agent')
  })

  it('refuses a file that still names a runtime, saying where it moved, and writes nothing', async () => {
    const home = freshHome()
    mkdirSync(home, { recursive: true })
    const before = `database:\n  store: postgres\n  url: ${URL_}\nruntime:\n  agent: codex\n`
    writeFileSync(configPath({ LINGTAI_HOME: home }), before)
    const { world: w, seen } = world(home, {})
    expect(await initCommand(flagsFromArgv([]), w)).toBe(1)
    expect(seen.lines.at(-1)).toContain('runtime.agent in that project')
    expect(config(home)).toBe(before)
    expect(seen.boards).toBe(0)
  })

  it('refuses without git, before asking anything', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, { git: null })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(1)
    expect(seen.asked).toEqual([])
    expect(config(home)).toBeNull()
  })

  it('does not create a second App beside one that does not answer', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, {
      answers: [URL_],
      app: { configured: true, ok: false, why: '401 A JSON web token could not be decoded' },
    })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(1)
    expect(seen.boards).toBe(0)
    expect(seen.opened).toEqual([])
  })

  it('uses a database already set in the environment, verifies it, and writes nothing for it', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, { env: { LINGTAI_DATABASE_URL: URL_ } })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
    expect(seen.asked).toEqual([])
    expect(seen.connected).toEqual([URL_])
    expect(config(home)).toBe(GITHUB_APP)
    // It is the process's answer and not the file's, so the file still says nothing —
    // and the card reads the log the variable named.
    expect(cardRow(seen.lines, 'log')).toBe('Postgres · db.example — from LINGTAI_DATABASE_URL')
  })

  it('re-running a finished init reports the state and changes nothing', async () => {
    const home = freshHome()
    const db = database()
    expect(await initCommand(flagsFromArgv([]), world(home, { answers: [URL_] }, db).world)).toBe(0)
    const before = config(home)
    const mtime = statSync(configPath({ LINGTAI_HOME: home })).mtimeMs

    // The board is up, as it is on a finished machine, so its port is taken.
    const again = world(
      home,
      {
        answers: [''],
        app: { configured: true, ok: true, slug: 'lingtai-me', owner: 'me' },
        running: 'http://127.0.0.1:3200',
      },
      db,
    )
    expect(await initCommand(flagsFromArgv([]), again.world)).toBe(0)
    expect(again.seen.boards).toBe(0)
    expect(again.seen.opened).toEqual(['http://127.0.0.1:3200/setup/repository'])

    // Asked again, with the store it has as the default; Enter keeps it and writes nothing (0125 §6).
    expect(again.seen.asked).toEqual(['ask:database'])
    expect(config(home)).toBe(before)
    expect(statSync(configPath({ LINGTAI_HOME: home })).mtimeMs).toBe(mtime)
    // The database was reached again, and the card reports the state it found.
    expect(again.seen.connected).toEqual([URL_, URL_])
    expect(cardRow(again.seen.lines, 'log')).toBe('Postgres · db.example')
    expect(cardRow(again.seen.lines, 'agents')).toMatch(/^claude-code ✓/)
    expect(cardRow(again.seen.lines, 'github')).toBe('the App lingtai-me')
  })

  it('refuses a config.yml that does not parse, rather than writing over it', async () => {
    const home = freshHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(configPath({ LINGTAI_HOME: home }), 'database: [unclosed\n')
    const { world: w, seen } = world(home, { answers: [URL_] })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(1)
    expect(seen.asked).toEqual([])
    expect(config(home)).toBe('database: [unclosed\n')
  })

  it('never prints a password', () => {
    expect(redact(URL_)).toBe('postgresql://me:***@db.example:5432/lingtai')
    expect(redact('postgresql://db.example/lingtai')).toBe('postgresql://db.example/lingtai')
  })
})

/**
 * #215, [0056](../../../doc/decisions-archive/0056-the-store-is-a-written-choice.md).
 * The store is a value this command writes; every assertion here reads it back
 * with `storeChoice`, which is the function a later command asks — a test that
 * only read the YAML would pass on exactly the file that made this ticket.
 */
describe('the store is written down, and the screen is a reading of it (#215)', () => {
  it('writes database.store beside the URL, at 0600', async () => {
    const home = freshHome()
    expect(await initCommand(flagsFromArgv([]), world(home, { answers: [URL_] }).world)).toBe(0)
    expect(config(home)).toContain('store: postgres')
    expect(statSync(configPath({ LINGTAI_HOME: home })).mode & 0o777).toBe(0o600)
    expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ store: 'postgres', url: URL_, where: 'config.yml' })
  })

  it('makes the empty answer the SQLite choice, and removes the URL the other store was opened by', async () => {
    const home = freshHome()
    // A machine on Postgres, switched by the edit 0056 leaves to this ticket:
    // `store` is the key, and the `url` the old store left behind is what made
    // the reviewer's finding — the screen said SQLite and the file went on
    // selecting Postgres.
    expect(await initCommand(flagsFromArgv([]), world(home, { answers: [URL_] }).world)).toBe(0)
    writeFileSync(configPath({ LINGTAI_HOME: home }), config(home)!.replace('store: postgres', 'store: sqlite'))
    expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ because: 'two keys' })

    const { world: w, seen } = world(home, { answers: [''] })

    // The choice is recorded and **setup finishes on it**: since #179 a written
    // `sqlite` opens a log, so there is a board to serve and no reason to exit
    // non-zero. Exiting 1 here told an operator whose machine was correctly set
    // up to go back and give a Postgres URL instead.
    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
    expect(seen.boards).toBe(1)

    expect(config(home)).toContain('store: sqlite')
    expect(config(home)).not.toContain('url:')
    // The assertion this ticket exists for: what is read afterwards is not Postgres.
    const read = storeChoice({ LINGTAI_HOME: home })
    expect(read).toMatchObject({ store: 'sqlite', path: join(home, 'lingtai.db') })
    expect(cardRow(seen.lines, 'log')).toBe('SQLite')
    // And nothing offers Postgres as the store this version runs on.
    expect(seen.lines.join('\n')).not.toContain('--database-url')
  })

  it('confirms with the same function a later command asks, and never with the answer typed', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, { answers: [URL_] })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
    // Literally the later command's answer, rendered the one way.
    const read = storeChoice({ LINGTAI_HOME: home })
    expect(read).toMatchObject({ store: 'postgres', url: URL_ })
    expect(cardRow(seen.lines, 'log')).toBe(`Postgres · ${new URL((read as { url: string }).url).hostname}`)
  })

  it('repairs the two refusals a file can be in, saying what was wrong with it first', async () => {
    const contradiction = `database:\n  store: sqlite\n  url: ${URL_}\n`
    const noUrl = 'database:\n  store: postgres\n'
    for (const [written, quoted] of [
      [contradiction, 'two keys disagreeing'],
      [noUrl, 'names no database.url'],
    ] as const) {
      const home = freshHome()
      mkdirSync(home, { recursive: true })
      writeFileSync(configPath({ LINGTAI_HOME: home }), written)
      const { world: w, seen } = world(home, { answers: [URL_] })

      expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
      expect(seen.lines.join('\n')).toContain(quoted)
      expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ store: 'postgres', url: URL_ })
      expect(config(home)).toContain('store: postgres')
    }
  })

  it('leaves a machine a second run completes, whichever question an interruption landed in', async () => {
    const home = freshHome()
    const db = database()
    // Stopped while connecting: nothing is written, so nothing half-opens.
    await expect(
      initCommand(flagsFromArgv([]), world(home, { answers: [URL_], interruptAt: 'database' }, db).world),
    ).rejects.toThrow(Interrupted)
    expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ because: 'nothing chosen' })

    // Stopped after it: the store is written, and the second run asks it again, with it as the default.
    await expect(
      initCommand(flagsFromArgv([]), world(home, { answers: [URL_], interruptAt: 'app' }, db).world),
    ).rejects.toThrow(Interrupted)
    expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ store: 'postgres', url: URL_ })
    // Beside, then renamed over: what `install.sh` runs this under can stop at
    // any point and leave a whole file or none, never half of one.
    expect(readdirSync(home).filter((name) => name.includes('partial'))).toEqual([])

    const second = world(home, { answers: [''] }, db)
    expect(await initCommand(flagsFromArgv([]), second.world)).toBe(0)
    expect(second.seen.asked).toEqual(['ask:database'])
  })

  it('is the exported variable that wins, and the card reads the log it named', async () => {
    const home = freshHome()
    mkdirSync(home, { recursive: true })
    // The file says SQLite; the process was handed a URL, and 0056 §3 is that it wins.
    writeFileSync(configPath({ LINGTAI_HOME: home }), 'database:\n  store: sqlite\n')
    const { world: w, seen } = world(home, { env: { LINGTAI_DATABASE_URL: URL_ } })
    expect(await initCommand(flagsFromArgv([]), w)).toBe(0)
    expect(seen.connected).toEqual([URL_])
    expect(cardRow(seen.lines, 'log')).toBe('Postgres · db.example — from LINGTAI_DATABASE_URL')
    // And nothing was written over: the file's choice is still the file's.
    expect(config(home)).toContain('store: sqlite')
  })
})

/**
 * #345. `--store` answers the store question with nobody at a terminal, by the
 * same lines the empty answer takes — and refuses by name, writing nothing,
 * wherever the machine would not obey it. "No terminal" here means the
 * *database* question: its world has no `answers` queued for it, so `ask`
 * returns null exactly as `liveInitWorld`'s does without a TTY, and
 * `seen.asked` says the question was not reached at all.
 *
 * It is not also true of the project and App questions (#393): `ask`'s mock
 * answers those `github`/`create` by default whether or not a terminal is
 * meant to be there, so a test below that wants a genuinely headless run all
 * the way to the board passes `--project local` (or `--project github
 * --github-app skip`) the way a real script would — and one test pins the
 * regression this leaves otherwise: `--store sqlite` alone, with the project
 * question put at a true no-terminal world (`project: null`), refuses there
 * rather than finishing setup.
 */
describe('--store answers the store question without a terminal (#345)', () => {
  function written(home: string): { text: string | null; mtime: number | null } {
    const path = configPath({ LINGTAI_HOME: home })
    return { text: config(home), mtime: existsSync(path) ? statSync(path).mtimeMs : null }
  }

  it('without it, nobody at a terminal is still a refusal that names --store sqlite', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, {})
    expect(await initCommand(flagsFromArgv([]), w)).toBe(1)
    expect(seen.lines.at(-1)).toContain('--store sqlite')
    expect(config(home)).toBeNull()
  })

  it('--store sqlite, with --local <dir> --main <branch>, writes database.store: sqlite, leaves no database.url, and finishes setup', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, {
      gitPlan: LOCAL_REPO_GIT,
    })
    expect(
      await initCommand(
        flagsFromArgv(['--store', 'sqlite', '--local', '/repo', '--main', 'main', ...PROJECT_FLAGS]),
        w,
      ),
    ).toBe(0)
    expect(seen.asked).toEqual([])
    expect(seen.connected).toEqual([])
    expect(config(home)).toBe('database:\n  store: sqlite\n')
    expect(statSync(configPath({ LINGTAI_HOME: home })).mode & 0o777).toBe(0o600)
    expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ store: 'sqlite', path: join(home, 'lingtai.db') })
    expect(cardRow(seen.lines, 'log')).toBe('SQLite')
    // The local branch never asks for a board's URL (#434) — nothing here
    // opens a wizard, so nothing starts one.
    expect(seen.boards).toBe(0)
  })

  it('--store sqlite alone, with nobody at the project question either, writes the store and refuses there — not the usage line "Nothing was written" (#393)', async () => {
    const home = freshHome()
    const { world: w, seen } = world(home, { project: null })
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), w)).toBe(1)
    const said = seen.lines.at(-1)!
    expect(said).toContain('--project github, or --project local')
    expect(said).toContain('saved log SQLite; nothing of the project was written')
    expect(said).not.toContain('Nothing was written')
    // The store it names is kept: this is the claim the message makes good on.
    expect(config(home)).toBe('database:\n  store: sqlite\n')
    // The project question is refused before anything asks `boardUrl()` for a
    // URL (#434's lazy start) — a refusal here means no board was ever asked for.
    expect(seen.boards).toBe(0)
  })

  it('writes the same file the empty answer does', async () => {
    const flagged = freshHome()
    const answered = freshHome()
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), world(flagged, {}).world)).toBe(0)
    expect(await initCommand(flagsFromArgv([]), world(answered, { answers: [''] }).world)).toBe(0)
    expect(config(flagged)).toBe(config(answered))
  })

  it('over a machine already on SQLite, reports it and writes nothing', async () => {
    const home = freshHome()
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), world(home, {}).world)).toBe(0)
    const before = written(home)
    const again = world(home, {})
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), again.world)).toBe(0)
    expect(written(home)).toEqual(before)
    expect(again.seen.asked).toEqual([])
  })

  it('completes the switch the documented edit leaves — store: sqlite beside the old url', async () => {
    const home = freshHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(configPath({ LINGTAI_HOME: home }), `# mine\ndatabase:\n  store: sqlite\n  url: ${URL_}\n`)
    const { world: w, seen } = world(home, {})
    expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), w)).toBe(0)
    expect(seen.lines.join('\n')).toContain('two keys disagreeing')
    expect(config(home)).toContain('# mine')
    expect(config(home)).not.toContain('url:')
    expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ store: 'sqlite' })
  })

  describe('refuses by name, and writes nothing, where the machine would not obey it', () => {
    it('beside --database-url', async () => {
      const home = freshHome()
      const { world: w, seen } = world(home, {})
      expect(await initCommand(flagsFromArgv(['--store', 'sqlite', '--database-url', URL_]), w)).toBe(2)
      expect(seen.lines.at(-1)).toContain('name two different stores')
      expect(seen.connected).toEqual([])
      expect(config(home)).toBeNull()
    })

    it('beside an exported LINGTAI_DATABASE_URL, which wins over the file', async () => {
      const home = freshHome()
      const { world: w, seen } = world(home, { env: { LINGTAI_DATABASE_URL: URL_ } })
      expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), w)).toBe(1)
      const said = seen.lines.at(-1)!
      expect(said).toContain('LINGTAI_DATABASE_URL, exported into this process')
      expect(said).toContain('say SQLite and run Postgres')
      expect(said).not.toContain('secret')
      expect(seen.connected).toEqual([])
      expect(config(home)).toBeNull()
    })
  })

  describe('another store is a change: written, and said (#1474)', () => {
    it('--store sqlite over a machine that already wrote postgres writes sqlite, drops the url, and says the log is new', async () => {
      const home = freshHome()
      expect(await initCommand(flagsFromArgv([]), world(home, { answers: [URL_] }).world)).toBe(0)
      const { world: w, seen } = world(home, {})
      await initCommand(flagsFromArgv(['--store', 'sqlite']), w)
      expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ store: 'sqlite' })
      expect(config(home)).not.toContain('url:')
      expect(seen.lines.join('\n')).toContain('new, empty')
      expect(seen.lines.join('\n')).not.toContain('secret')
    })

    it('over postgres written with no url, and over a url written before the store was (#186), it is the same change', async () => {
      for (const text of [
        'database:\n  store: postgres\n',
        `database:\n  url: ${URL_}\n`,
        `database:\n  store: postgress\n  url: ${URL_}\n`,
      ]) {
        const home = freshHome()
        mkdirSync(home, { recursive: true })
        writeFileSync(configPath({ LINGTAI_HOME: home }), text)
        const { world: w, seen } = world(home, {})
        await initCommand(flagsFromArgv(['--store', 'sqlite']), w)
        expect(storeChoice({ LINGTAI_HOME: home })).toMatchObject({ store: 'sqlite' })
        expect(seen.lines.join('\n')).not.toContain('secret')
      }
    })
  })

  describe('--store postgres', () => {
    it('with --database-url, is --database-url', async () => {
      const home = freshHome()
      const { world: w, seen } = world(home, {})
      expect(await initCommand(flagsFromArgv(['--store', 'postgres', '--database-url', URL_]), w)).toBe(0)
      expect(seen.asked).toEqual([])
      expect(config(home)).toBe(`database:\n  store: postgres\n  url: ${URL_}\n${GITHUB_APP}`)
    })

    it('--database-url alone, with no --store, still repoints a machine already settled on another database that still answers', async () => {
      const home = freshHome()
      expect(
        await initCommand(flagsFromArgv(['--store', 'postgres', '--database-url', URL_]), world(home, {}).world),
      ).toBe(0)
      const newer = 'postgresql://me:pw@db.new.example:5432/lingtai'
      const { world: w, seen } = world(home, { answering: [URL_, newer] })
      expect(await initCommand(flagsFromArgv(['--database-url', newer]), w)).toBe(0)
      expect(seen.asked).toEqual([])
      expect(seen.connected).toEqual([URL_, newer])
      expect(config(home)).toBe(`database:\n  store: postgres\n  url: ${newer}\n${GITHUB_APP}`)
    })

    it('with an exported LINGTAI_DATABASE_URL instead, uses it and writes nothing for it', async () => {
      const home = freshHome()
      const { world: w } = world(home, { env: { LINGTAI_DATABASE_URL: URL_ } })
      expect(await initCommand(flagsFromArgv(['--store', 'postgres']), w)).toBe(0)
      expect(config(home)).toBe(GITHUB_APP)

      // Naming the same database is that same run; naming another is refused, never ignored.
      const same = world(home, { env: { LINGTAI_DATABASE_URL: URL_ } })
      expect(await initCommand(flagsFromArgv(['--store', 'postgres', '--database-url', URL_]), same.world)).toBe(0)
      const other = world(home, { env: { LINGTAI_DATABASE_URL: URL_ } })
      const elsewhere = 'postgresql://me:hunter2@elsewhere.example/lingtai'
      expect(await initCommand(flagsFromArgv(['--store', 'postgres', '--database-url', elsewhere]), other.world)).toBe(
        1,
      )
      expect(other.seen.connected).toEqual([])
      expect(other.seen.lines.at(-1)).toContain('exported URL wins')
      expect(other.seen.lines.join('\n')).not.toMatch(/secret|hunter2/)
      expect(config(home)).toBe(GITHUB_APP)
    })

    it('--database-url alone, naming another database than an exported LINGTAI_DATABASE_URL, is refused rather than ignored', async () => {
      const home = freshHome()
      const { world: w, seen } = world(home, { env: { LINGTAI_DATABASE_URL: URL_ } })
      const other = 'postgresql://me:pw@db.new.example:5432/lingtai'
      expect(await initCommand(flagsFromArgv(['--database-url', other]), w)).toBe(1)
      expect(seen.connected).toEqual([])
      expect(seen.lines.at(-1)).toContain('exported URL wins')
      expect(seen.lines.join('\n')).not.toContain('--store postgres')
      expect(config(home)).toBeNull()
    })

    it("with no URL, or an empty one, is a usage refusal — never the empty answer's SQLite", async () => {
      for (const argv of [
        ['--store', 'postgres'],
        ['--store', 'postgres', '--database-url', ''],
        ['--database-url', ''],
      ]) {
        const home = freshHome()
        const { world: w, seen } = world(home, { answers: [''] })
        expect(await initCommand(flagsFromArgv(argv), w)).toBe(2)
        expect(seen.asked).toEqual([])
        expect(seen.connected).toEqual([])
        expect(config(home)).toBeNull()
      }
    })

    it('--database-url alone, given as the empty string, refuses rather than repointing a settled machine to SQLite', async () => {
      const home = freshHome()
      expect(
        await initCommand(flagsFromArgv(['--store', 'postgres', '--database-url', URL_]), world(home, {}).world),
      ).toBe(0)
      const before = config(home)
      const { world: w, seen } = world(home, {})
      expect(await initCommand(flagsFromArgv(['--database-url', '']), w)).toBe(2)
      expect(seen.asked).toEqual([])
      expect(seen.connected).toEqual([])
      expect(config(home)).toBe(before)
    })

    it('--database-url alone, given as the empty string beside an exported LINGTAI_DATABASE_URL, is the same usage refusal — never "unset it"', async () => {
      const home = freshHome()
      const { world: w, seen } = world(home, { env: { LINGTAI_DATABASE_URL: URL_ } })
      expect(await initCommand(flagsFromArgv(['--database-url', '']), w)).toBe(2)
      expect(seen.connected).toEqual([])
      expect(seen.lines.at(-1)).toContain('takes a postgres:// URL')
      expect(seen.lines.join('\n')).not.toContain('exported URL wins')
      expect(config(home)).toBeNull()
    })

    it('whose URL does not answer refuses, rather than going on with the SQLite the file already says', async () => {
      const home = freshHome()
      expect(await initCommand(flagsFromArgv(['--store', 'sqlite']), world(home, {}).world)).toBe(0)
      const before = written(home)
      const gone = 'postgresql://me@gone.example/lingtai'
      const { world: w, seen } = world(home, { answers: [''] })
      expect(await initCommand(flagsFromArgv(['--store', 'postgres', '--database-url', gone]), w)).toBe(1)
      expect(seen.connected).toEqual([gone])
      expect(seen.asked).toEqual([])
      expect(seen.boards).toBe(0)
      expect(written(home)).toEqual(before)
    })
  })

  it('--store takes sqlite or postgres and nothing else', async () => {
    const home = freshHome()
    const { world: w } = world(home, {})
    expect(await initCommand(flagsFromArgv(['--store', 'mysql']), w)).toBe(2)
    expect(config(home)).toBeNull()
  })
})
