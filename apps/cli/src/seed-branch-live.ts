/**
 * The real ports of `seed new`, `seed merge` and `seed drop` (#1705): the project's mirror and worktrees, the claude-code
 * runtime in srt, and `verifySeed` run in this process after each of the agent's rounds. The commands themselves are
 * `seed-branch.ts`, which a test runs on fakes.
 */
import { link, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import { createRuntime, writeUnhookedSettingsEffect } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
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

/**
 * A claim on one file: created exclusively, holding this process's pid. A file whose process is gone is taken over by
 * moving it aside, which only one of two racing commands can do; the file moved was checked to be the one that was judged
 * dead, and one that was not (a live claim made in between) is put back. A file that does not say a pid is a claim being
 * written, and holds until it is old.
 */
const takeClaim = (file: string): Effect.Effect<boolean, Error> =>
  Effect.gen(function* () {
    yield* io(() => mkdir(dirname(file), { recursive: true }))
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const made = yield* io(() => writeFile(file, `${process.pid}\n`, { flag: 'wx' })).pipe(
        Effect.as(true),
        Effect.catch((e) => ((e as NodeJS.ErrnoException).code === 'EEXIST' ? Effect.succeed(false) : Effect.fail(e))),
      )
      if (made) return true
      const text = yield* io(() => readFile(file, 'utf8')).pipe(
        Effect.catch((e) => (isGone(e) ? Effect.succeed(null) : Effect.fail(e))),
      )
      if (text === null) continue
      const pid = Number.parseInt(text, 10)
      if (Number.isInteger(pid) && pid > 0 && isAlive(pid)) return false
      if (!Number.isInteger(pid)) {
        const info = yield* io(() => stat(file)).pipe(
          Effect.catch((e) => (isGone(e) ? Effect.succeed(null) : Effect.fail(e))),
        )
        if (info === null) continue
        if (Date.now() - info.mtimeMs < CLAIM_UNREADABLE_MS) return false
      }
      const aside = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`
      const moved = yield* io(() => rename(file, aside)).pipe(
        Effect.as(true),
        Effect.catch((e) => (isGone(e) ? Effect.succeed(false) : Effect.fail(e))),
      )
      if (!moved) continue
      const was = yield* io(() => readFile(aside, 'utf8')).pipe(Effect.orElseSucceed(() => ''))
      if (was === text) {
        yield* io(() => rm(aside, { force: true }))
        continue
      }
      // A live claim was made between the read and the move: put it back, unless a newer one is there already.
      yield* io(() => link(aside, file)).pipe(Effect.ignore)
      yield* io(() => rm(aside, { force: true }))
      return false
    }
    return false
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
        const run = gitEffect(args, { cwd: where.cwd ?? mirror, ...(token === undefined ? {} : { token }) })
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
          if (taken) yield* Effect.addFinalizer(() => io(() => rm(file, { force: true })).pipe(Effect.ignore))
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
          // No allow rule for `lingtai`: the try is made by `seed new`, outside this sandbox (ADR 0127 §1).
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
