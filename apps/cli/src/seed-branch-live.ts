/**
 * The real ports of `seed write`, `seed merge` and `seed drop` (#1705): the project's mirror and worktrees, the claude-code
 * runtime in srt, and `verifySeed` run in this process after each of the agent's rounds. The commands themselves are
 * `seed-branch.ts`, which a test runs on fakes.
 */
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import { commandEffect } from '@lingtai/actions'
import { createRuntime, writeUnhookedSettingsEffect } from '@lingtai/agent'
import { extensionEnv, productionPatterns, resolveAgentEnv, runnableEnv } from '@lingtai/agent-env'
import { decidePassSandbox, runtimesOf } from '@lingtai/conductor'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import { githubClientAuth, lockDir, repoRoot, stateDir } from '@lingtai/env'
import { createGitHubClient } from '@lingtai/github'
import { readProjectEffect } from '@lingtai/project'
import { remoteOf } from '@lingtai/recipe'
import { parseDuration } from '@lingtai/recipe/duration'
import { branchOf as branchOfRecipe, ceilingOf, verifyOf } from '@lingtai/recipe/settings'
import {
  checkedOutAt,
  ensureMirrorEffect,
  gitEffect,
  isLocalRemote,
  mirrorPathFor,
  mirrorWrite,
  worktreePath,
} from '@lingtai/repo'
import { standInExcludes } from '@lingtai/sandbox'
import { SeedFiles, readSeeds } from '@lingtai/verify'
import { EnvironmentFailed } from '@lingtai/verify/environment'
import { Effect } from 'effect'

import { chooseProject, registeredProjects } from './pr.ts'
import { runSandboxOf } from './run-sandbox.ts'
import { processSandbox } from './sandbox.ts'
import type { GitAnswer, SeedBranchParts, SeedSession, TryRequest, TryResult } from './seed-branch.ts'
import { diskSeedFiles } from './seed-shell.ts'
import { verifySeed, realSeedParts } from './verify-seed.ts'
import { recipeOf } from './verify.ts'
import { WRITE_SEED_SKILL } from './write-seed-skill.ts'

const TOKEN_MS = 60_000
const PREPARE_TIMEOUT = '10m'

/** The `run:` actions of a recipe step, in order, with the timeout `resolvedRunActions` drops and the names each declares. */
const runActions = (
  actions: readonly unknown[],
): { name: string; run: string; timeout?: string; env: readonly string[] }[] =>
  actions.flatMap((a) => {
    if (typeof a !== 'object' || a === null || typeof (a as { run?: unknown }).run !== 'string') return []
    const { name, run, timeout, env } = a as { name?: unknown; run: string; timeout?: unknown; env?: unknown }
    return [
      {
        name: typeof name === 'string' ? name : '',
        run,
        env: Array.isArray(env) ? env.filter((n): n is string => typeof n === 'string') : [],
        ...(typeof timeout === 'string' ? { timeout } : {}),
      },
    ]
  })

const asError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

const io = <A>(f: () => Promise<A>): Effect.Effect<A, Error> => Effect.tryPromise({ try: f, catch: asError })

const isGone = (e: Error): boolean => (e as NodeJS.ErrnoException).code === 'ENOENT'

const CLAIM_UNREADABLE_MS = 60_000

/** Whether a process is running: a signal of 0 only asks. `EPERM` is a process of somebody else's, and so alive. */
const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

const exclusive = (file: string, text: string): Effect.Effect<boolean, Error> =>
  io(() => writeFile(file, text, { flag: 'wx' })).pipe(
    Effect.as(true),
    Effect.catch((e) => ((e as NodeJS.ErrnoException).code === 'EEXIST' ? Effect.succeed(false) : Effect.fail(e))),
  )

const readOrNull = (file: string): Effect.Effect<string | null, Error> =>
  io(() => readFile(file, 'utf8')).pipe(Effect.catch((e) => (isGone(e) ? Effect.succeed(null) : Effect.fail(e))))

/** Whether the text of a claim names a process that is gone, or is a claim nobody finished writing for too long. */
const isAbandoned = (file: string, text: string): Effect.Effect<boolean, Error> =>
  Effect.gen(function* () {
    const pid = Number.parseInt(text, 10)
    if (Number.isInteger(pid) && pid > 0) return !isAlive(pid)
    const info = yield* io(() => stat(file)).pipe(
      Effect.catch((e) => (isGone(e) ? Effect.succeed(null) : Effect.fail(e))),
    )
    return info !== null && Date.now() - info.mtimeMs >= CLAIM_UNREADABLE_MS
  })

/**
 * A claim on one file: created exclusively, holding this process's pid. A file whose process is gone is replaced only by
 * the one command that holds the `.reclaim` file beside it, exclusively, and only after it reads the file again under that
 * hold and finds it still the abandoned one: nobody else can have replaced it in between, because replacing is what the
 * hold is for, and nobody moves a live claim away to look at it. A `.reclaim` file left by a command that died inside the
 * hold is not taken over: the claim then fails, and the file is the one to remove by hand.
 */
const takeClaim = (file: string): Effect.Effect<boolean, Error> =>
  Effect.gen(function* () {
    yield* io(() => mkdir(dirname(file), { recursive: true }))
    const mine = `${process.pid}\n`
    if (yield* exclusive(file, mine)) return true
    const seen = yield* readOrNull(file)
    if (seen === null) return yield* exclusive(file, mine)
    if (!(yield* isAbandoned(file, seen))) return false
    const hold = `${file}.reclaim`
    if (!(yield* exclusive(hold, mine))) return false
    return yield* Effect.gen(function* () {
      const again = yield* readOrNull(file)
      if (again !== null) {
        if (again !== seen) return false
        yield* io(() => rm(file, { force: true }))
      }
      return yield* exclusive(file, mine)
    }).pipe(Effect.ensuring(io(() => rm(hold, { force: true })).pipe(Effect.ignore)))
  })

/** Lingtai's mirror of the project is where every seed worktree is cut from: never the person's checkout. */
const openSession = (project: string | null): Effect.Effect<SeedSession | string, Error> =>
  Effect.gen(function* () {
    const chosen = yield* chooseProject(project ?? undefined, registeredProjects)
    if ('refused' in chosen) return chosen.refused.verdict.detail ?? 'no project'
    const name = chosen.project
    const state = yield* readProjectEffect(name).pipe(Effect.mapError(asError))
    if (state === null) return `no project named ${name} is registered — run lingtai add <owner>/<repo>`
    const { recipe } = yield* currentRecipeEffect(state).pipe(Effect.mapError(asError))
    const verify = verifyOf(recipe)
    const run = ceilingOf(recipe).run
    const home = stateDir()
    const slug = state.owner === null || state.project === null ? null : { owner: state.owner, repo: state.project }
    const remote = remoteOf(recipe) ?? undefined
    const mirror = mirrorPathFor(name, home)

    const tokenOf = Effect.gen(function* () {
      if (slug === null) return undefined
      return yield* Effect.gen(function* () {
        const client = yield* io(() => createGitHubClient({ auth: githubClientAuth(), ...slug }))
        return yield* io(() => client.token())
      }).pipe(
        Effect.timeoutOrElse({
          duration: TOKEN_MS,
          orElse: () => Effect.fail(new Error(`the installation token did not arrive in ${TOKEN_MS}ms`)),
        }),
      )
    })

    const git: SeedSession['git'] = (args, where = {}) =>
      Effect.gen(function* () {
        const token = where.remote === true ? yield* tokenOf : undefined
        // Untrimmed: `status --porcelain` starts with a space for an unstaged change, and a path may begin with one, so the
        // text is what git wrote and its callers trim what they mean to.
        const run = gitEffect(args, {
          cwd: where.cwd ?? mirror,
          trimOutput: false,
          ...(token === undefined ? {} : { token }),
        })
        const held = where.write === true ? mirrorWrite(mirror, run) : run
        return yield* held.pipe(
          Effect.map((stdout): GitAnswer => ({ code: 0, stdout, stderr: '' })),
          Effect.catch((err) =>
            typeof err.exitCode === 'number'
              ? Effect.succeed<GitAnswer>({ code: err.exitCode, stdout: err.stdout ?? '', stderr: err.stderr ?? '' })
              : Effect.fail(asError(err)),
          ),
        )
      })

    const session: SeedSession = {
      facts: {
        project: name,
        seeds: verify.seeds,
        target: branchOfRecipe(recipe),
        limits: {
          wallMs: parseDuration(run.wall),
          ...(typeof run.turns === 'number' ? { turns: run.turns } : {}),
          ...(run.usd === undefined ? {} : { usd: run.usd }),
        },
        runtime: 'claude-code',
        worktreeOf: (id) => worktreePath(home, name, id),
        worktreesDir: join(home, 'worktrees', name),
      },
      // Read from the one home the skill has: under `repoRoot()`, which is `dist/` in a release.
      skill: io(() => readFile(resolve(repoRoot(), WRITE_SEED_SKILL), 'utf8')),
      fetch: Effect.gen(function* () {
        const token = yield* tokenOf
        const decided = yield* decidePassSandbox(recipe.sandbox, processSandbox).pipe(Effect.orElseSucceed(() => null))
        const sandboxed = decided !== null
        yield* ensureMirrorEffect({
          project: name,
          owner: slug?.owner ?? '',
          repo: slug?.repo ?? name,
          remote,
          token,
          home,
          ...(sandboxed ? { exclude: standInExcludes } : {}),
        }).pipe(Effect.mapError(asError), Effect.asVoid)
      }),
      git,
      checkedOut: (branch) =>
        Effect.gen(function* () {
          if (remote === undefined || !isLocalRemote(remote)) return null
          const listed = yield* gitEffect(['worktree', 'list', '--porcelain'], { cwd: remote }).pipe(
            Effect.mapError(asError),
          )
          const found = checkedOutAt(listed, branch)
          if (found === 'unreadable') return yield* Effect.fail(new Error(`could not read the worktrees of ${remote}`))
          return found === null ? null : found.dir
        }),
      readText: (path) =>
        io(() => readFile(path, 'utf8')).pipe(Effect.catch((e) => (isGone(e) ? Effect.succeed(null) : Effect.fail(e)))),
      list: (dir) =>
        io(() => readdir(dir)).pipe(Effect.catch((e) => (isGone(e) ? Effect.succeed([] as string[]) : Effect.fail(e)))),
      remove: (path) => io(() => rm(path, { recursive: true, force: true })),
      claim: (id) =>
        Effect.gen(function* () {
          const file = join(lockDir(), 'seed', name, `${id}.lock`)
          const taken = yield* takeClaim(file)
          // Removed only while it still says this process: a claim is never another command's to lose.
          if (taken)
            yield* Effect.addFinalizer(() =>
              readOrNull(file).pipe(
                Effect.flatMap((text) =>
                  text === `${process.pid}\n` ? io(() => rm(file, { force: true })) : Effect.void,
                ),
                Effect.ignore,
              ),
            )
          return taken
        }),
      readSeeds: (dir) =>
        readSeeds(dir).pipe(
          Effect.provideService(SeedFiles, diskSeedFiles),
          Effect.map((read) => ({
            names: read.seeds.map((s) => s.name),
            refused: read.refused.map((r) => ({ name: basename(r.dir.replace(/\/+$/, '')), reason: r.reason })),
          })),
          Effect.mapError(asError),
        ),
      agent: (request) =>
        Effect.gen(function* () {
          const runtime = yield* Effect.try({ try: () => createRuntime('claude-code'), catch: asError })
          // No allow rule for `lingtai`: the try is made by `seed write`, outside this sandbox (ADR 0127 §1).
          const settingsPath = yield* writeUnhookedSettingsEffect(request.runId, 'seed', home, false).pipe(
            Effect.mapError(asError),
          )
          const pass = yield* decidePassSandbox(recipe.sandbox, processSandbox).pipe(Effect.mapError(asError))
          // The recipe's own sandbox decision: a `refused` one stops the run with its sentence, never unsandboxed.
          const sandbox = runSandboxOf(pass, {
            project: name,
            runtime: 'claude-code',
            codexNamed: runtimesOf(recipe).includes('codex'),
            worktree: request.cwd,
            runId: request.runId,
            home,
            hostHome: homedir(),
          })
          const outcome = yield* runtime
            .run({
              ...(sandbox === undefined ? {} : { sandbox }),
              runId: request.runId,
              cwd: request.cwd,
              prompt: request.prompt,
              settingsPath,
              env: runnableEnv({}),
              limits: request.limits,
              signal: request.signal,
              traceTools: true,
            })
            .pipe(Effect.mapError(asError))
          return {
            turns: outcome.turns,
            durationMs: outcome.durationMs,
            costUsd: outcome.costUsd,
            failure: outcome.failure ?? null,
          }
        }),
      verify: (request) => tryIn(name, request),
      prepare: (root, signal, log) =>
        Effect.gen(function* () {
          const actions = runActions(recipe.steps.prepared)
          if (actions.length === 0) return
          const failed = (message: string, tail: string) =>
            new EnvironmentFailed({ step: 'install', message, tail, interrupted: signal.aborted })
          // An abort that landed during an await is already past: `commandEffect` listens only for later ones.
          const cancelled = Effect.suspend(() =>
            signal.aborted ? Effect.fail(failed('interrupted before the install started', '')) : Effect.void,
          )
          yield* cancelled
          // The names the recipe declared beside the actions, read the way a ticket's run reads them (0037 §1).
          const resolved = yield* Effect.tryPromise({
            try: () =>
              resolveAgentEnv({ project: name, required: [], allow: [...new Set(actions.flatMap((a) => a.env))] }),
            catch: (e) => failed(`the environment could not be read: ${asError(e).message}`, ''),
          })
          for (const a of actions) {
            yield* cancelled
            const label = a.name === '' ? a.run : a.name
            const env = yield* Effect.try({
              try: () =>
                runnableEnv(extensionEnv(resolved.merged, a.env, productionPatterns(recipe.env.refuseHosts)).values),
              catch: (e) => failed(`${label} was refused: ${asError(e).message}`, ''),
            })
            log(`$ ${a.run}`)
            let partial = ''
            const out = yield* commandEffect({
              run: a.run,
              timeoutMs: parseDuration(a.timeout ?? PREPARE_TIMEOUT),
              timeoutLabel: a.timeout ?? PREPARE_TIMEOUT,
              cwd: root,
              env,
              signal,
              // The shell is a group of its own, so a timeout or an abort takes what it started too.
              ownGroup: true,
              onOutput: (chunk) => {
                const lines = (partial + chunk).split('\n')
                partial = lines.pop() ?? ''
                for (const line of lines) log(line)
              },
            })
            if (partial !== '') log(partial)
            if (!out.ok) {
              log(out.evidence)
              return yield* Effect.fail(failed(`${label} failed`, out.evidence))
            }
          }
        }),
      now: () => Date.now(),
      stamp: () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    }
    return session
  })

/** `verifySeed` in this process, over the seed worktree, returning right after the verdict. */
const tryIn = (project: string, request: TryRequest): Effect.Effect<TryResult, Error> =>
  Effect.gen(function* () {
    const lines: string[] = []
    let seedsLog: string | null = null
    const world = {
      log: (line: string) => {
        lines.push(line)
        if (line.startsWith('seeds.log: ')) seedsLog = line.slice('seeds.log: '.length)
      },
      err: (line: string) => void lines.push(line),
    }
    // The try runs inside what is left of the command's bound: its own controller, aborted by the caller's Ctrl+C, by
    // the wall time running out, or by its model calls costing the dollars that are left.
    const stop = new AbortController()
    let exhausted: 'time' | 'budget' | undefined
    const onAbort = (): void => stop.abort()
    request.abort.signal.addEventListener('abort', onAbort)
    if (request.abort.signal.aborted) stop.abort()
    const timer = setTimeout(
      () => {
        exhausted ??= 'time'
        stop.abort()
      },
      Math.max(0, request.limits.wallMs),
    )
    let usd = 0
    const code = yield* verifySeed(
      {
        sentence: request.sentence,
        name: request.name,
        env: request.env,
        project,
        keep: false,
        hold: false,
        root: request.root,
      },
      world,
      {
        ...realSeedParts,
        recipe: (p) => recipeOf(p, request.root),
        abort: stop,
        tally: (model, costUsd, ms) => {
          request.tally(model, costUsd, ms)
          usd += costUsd ?? 0
          if (request.limits.usd !== undefined && usd >= request.limits.usd) {
            exhausted ??= 'budget'
            stop.abort()
          }
        },
      },
    ).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          clearTimeout(timer)
          request.abort.signal.removeEventListener('abort', onAbort)
        }),
      ),
      Effect.mapError(asError),
    )
    return { code, lines, seedsLog, ...(exhausted === undefined ? {} : { exhausted }) }
  })

export const liveSeedBranchParts: SeedBranchParts = { open: openSession }
