/**
 * `lingtai verify run <script> --base <url>` (ADR 0132): the claude-code runtime as the model port, the
 * `--seed` command as the seed port, Ctrl+C, and what is printed. The runner is `@lingtai/verify`'s.
 *
 * Imported lazily by the command, and `playwright` lazily inside the adapter.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'

import { createRuntime, type RunOutcome, type Runtime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import { readProjectEffect } from '@lingtai/project'
import { verifyOf } from '@lingtai/recipe/settings'
import {
  type Model,
  type ModelAnswer,
  type Seed,
  SeedFailed,
  exitCodeOf,
  fsResultWriter,
  fsStash,
  parseScript,
  prepareResultsDir,
  runScript,
} from '@lingtai/verify'
import { type EnvironmentFailed, type StartOptions, startEnvironment, startedOf } from '@lingtai/verify/environment'
import { launchBrowser } from '@lingtai/verify/playwright'
import { Cause, Effect, type Scope } from 'effect'

import { chatDir, prepare, readerSettings } from './discuss.ts'
import { chooseProject, registeredProjects } from './pr.ts'

export interface VerifyOptions {
  script: string
  /** The application somebody started by hand; exactly one of `base` and `env` is set. */
  base: string | null
  /** The name of a `verify.environments` entry of the machine's recipe: set up, run against, stopped. */
  env: string | null
  /** The project `--env` reads the recipe of; null is the only registered one. */
  project: string | null
  /** Keep the environment's `{run:dir}` instead of removing it at stop. */
  keep: boolean
  /** A shell command run as `<command> <name> '<json>'` for each `given:`. Only with `base`. */
  seed: string | null
  /** The directory the results directory goes into; null is a new one under the system temp. */
  out: string | null
}

export interface VerifyWorld {
  log: (line: string) => void
  err: (line: string) => void
}

const liveWorld: VerifyWorld = { log: (l) => console.log(l), err: (l) => console.error(l) }

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/**
 * Where a seed's process group is written down for a restart to read (#1648): the environment's own callbacks, the
 * same ones `startEnvironment` records `setup` and `start` with, and the `{tmp}` the group belongs to. A seed is a
 * detached group of its own, and a `SIGKILL` of this process runs no cleanup, so what is not recorded here is a
 * process that keeps modifying the environment's database while the next attempt starts beside it.
 */
export type SeedRecord = Pick<StartOptions, 'onSpawning' | 'onSpawned' | 'onGroup' | 'onGroupGone'> & {
  readonly tmp: string
  /** When the leader started, as `ps` says; `startedOf` unless a test says otherwise. */
  readonly startedOf?: (pid: number) => string | null
}

const groupAlive = (pgid: number): boolean => {
  try {
    process.kill(-pgid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * The `--seed` port: `sh -c '<command> "$@"' sh <name> <json>`. The JSON is an argument and never part of the
 * shell text, so a `'` in it is data. stdio is inherited, as 022 did.
 *
 * With `record`, each seed is announced before it is spawned, its group recorded the moment it exists, and the
 * record forgotten once nothing is left in the group — as `startEnvironment` does for `setup` and `start`. A seed
 * that cannot be recorded is not run, and one whose start time cannot be read is stopped.
 */
export const commandSeed = (
  command: string,
  where: { cwd: string; env: Record<string, string> } | null = null,
  record: SeedRecord | null = null,
): Seed => {
  let spawned = 0
  return (name, args) =>
    Effect.callback<void, SeedFailed>((resume) => {
      // One step name per spawn, so that a record of one seed is never taken for another's.
      const step = `seed-${(spawned += 1)}`
      if (record !== null) {
        try {
          record.onSpawning?.({ step, tmp: record.tmp })
        } catch (e) {
          resume(
            Effect.fail(
              new SeedFailed({
                message: `seed ${name} was not started: its process group could not be recorded first: ${messageOf(e)}`,
              }),
            ),
          )
          return Effect.void
        }
      }
      const child = spawn('sh', ['-c', `${command} "$@"`, 'sh', name, JSON.stringify(args)], {
        stdio: 'inherit',
        // A group of its own, so that a worker the seed launched dies with it when the run is interrupted.
        detached: true,
        // `--base` inherits this process's environment, as it always did; an environment brings its own.
        ...(where === null ? {} : { cwd: where.cwd, env: where.env }),
      })
      const pgid = child.pid
      const kill = (): void => {
        if (pgid === undefined) child.kill()
        else
          try {
            process.kill(-pgid, 'SIGKILL')
          } catch {
            child.kill()
          }
      }
      // Recorded before anything else is asked of the system, then completed with the start time: a record with none
      // is read by a restart as "left, named, claim not released" while the leader is there.
      let unrecorded: string | null = null
      // A start time `ps` could not give is not yet a seed that cannot be recorded: a seed that has already exited
      // has no process to ask about. It is decided when the leader's exit is seen: a group that is gone needs no
      // record, and one that outlives its leader unrecorded is stopped. Until then the record, with no start time, is
      // what a restart reads as "left, named, claim not released".
      let startUnknown = false
      if (record !== null && pgid !== undefined) {
        const group = { step, command: `sh -c ${command}`, tmp: record.tmp }
        try {
          record.onGroup?.({ ...group, pgid, started: null })
          record.onSpawned?.(step)
          const started = (record.startedOf ?? startedOf)(pgid)
          if (started === null) startUnknown = true
          else record.onGroup?.({ ...group, pgid, started })
        } catch (e) {
          unrecorded = messageOf(e)
        }
      }
      const forget = (): void => {
        if (record === null || pgid === undefined || groupAlive(pgid)) return
        try {
          record.onGroupGone?.(pgid)
        } catch {
          // A record left behind names a group that is gone; `reconcile` says so and removes it.
        }
      }
      if (unrecorded !== null) {
        kill()
        forget()
        resume(
          Effect.fail(
            new SeedFailed({
              message: `seed ${name} was stopped: its process group could not be recorded: ${unrecorded}`,
            }),
          ),
        )
        return Effect.void
      }
      child.once('error', (e) => {
        forget()
        resume(Effect.fail(new SeedFailed({ message: `seed ${name} did not start: ${e.message}` })))
      })
      child.once('close', (code) => {
        if (startUnknown && groupAlive(pgid!)) {
          kill()
          forget()
          resume(
            Effect.fail(
              new SeedFailed({
                message: `seed ${name} was stopped: its process group could not be recorded: its start time could not be read`,
              }),
            ),
          )
          return
        }
        forget()
        resume(
          code === 0
            ? Effect.void
            : Effect.fail(new SeedFailed({ message: `seed ${name} exited ${code === null ? 'on a signal' : code}` })),
        )
      })
      // Interrupted: the group is killed and, once nothing is left in it, forgotten. A group a `SIGKILL` has not yet
      // finished is still there for a moment, so it is waited for rather than left recorded.
      return Effect.gen(function* () {
        kill()
        if (pgid !== undefined)
          for (let waited = 0; waited < 2_000 && groupAlive(pgid); waited += 25) yield* Effect.sleep(25)
        forget()
      })
    })
}

type Where = { cwd: string; settingsPath: string }

/**
 * The runtime that may read one run's results directory (#1643), and where that is. A call that asks to
 * `read` a path is answered by this runtime only if the path is inside `results`; anything else is refused
 * without spawning.
 */
export interface Reader {
  runtime: Runtime
  where: Where
  results: string
}

/**
 * The claude-code runtime, tool-free, as the model port. Every call has a run id of its own. A call that
 * names a file to `read` goes to `reader`'s runtime instead, which can read that directory and nothing else.
 */
export const runtimeModel = (runtime: Runtime, where: Where, env: Record<string, string>, reader?: Reader): Model => ({
  ask: (q) => {
    let use: { runtime: Runtime; where: Where } = { runtime, where }
    if (q.read !== undefined) {
      const rel = reader === undefined ? null : relative(reader.results, q.read)
      if (reader === undefined || rel === null || rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
        return Effect.succeed<ModelAnswer>({
          answer: null,
          costUsd: null,
          failure: `refused: ${q.read} is outside this run's results`,
        })
      }
      use = reader
    }
    return use.runtime
      .run({
        runId: q.callId,
        cwd: use.where.cwd,
        settingsPath: use.where.settingsPath,
        prompt: q.prompt,
        model: q.model,
        env,
        outputSchema: q.schema,
        // No `turns`: a schema answer is a forced tool call, and a one-turn cap that ends every call
        // unanswered is the failure to avoid. Bounded by time and money instead.
        limits: { wallMs: 120_000, usd: 0.5 },
        signal: q.signal,
      })
      .pipe(
        Effect.catchCause((cause): Effect.Effect<RunOutcome> => {
          if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause as Cause.Cause<never>)
          return Effect.succeed({
            exitCode: null,
            turns: 0,
            durationMs: 0,
            costUsd: null,
            failure: { kind: 'crash', detail: messageOf(Cause.squash(cause)) },
            text: null,
            sessionId: '',
          })
        }),
        Effect.map((o): ModelAnswer => ({
          // A refused Read leaves an answer that is not about the file: it is no answer at all.
          answer: q.read !== undefined && o.deniedTools?.includes('Read') ? null : (o.structured ?? null),
          costUsd: o.costUsd,
          ...(o.usage === undefined ? {} : { usage: o.usage }),
          failure:
            o.failure !== null
              ? `${o.failure.kind}: ${o.failure.detail}`
              : q.read !== undefined && o.deniedTools?.includes('Read')
                ? `permission-denied: the Read of ${q.read} was refused`
                : null,
        })),
      )
  },
})

/** What an environment gives a run: where the application is, and how to seed it. */
export interface StartedEnvironment {
  base: string
  seed: Seed | null
}

/**
 * Sets an environment up inside the caller's scope: its release stops it. `log` takes every line of the
 * environment's output and the stop's own notes.
 */
export type EnvironmentPort = (run: {
  signal: AbortSignal
  /** Called when the application's own process ends after the environment was handed over. */
  died: (failure: EnvironmentFailed) => void
  log: (line: string) => void
}) => Effect.Effect<StartedEnvironment, EnvironmentFailed, Scope.Scope>

const quoted = (path: string): string => `'${path.replaceAll("'", `'\\''`)}'`

/**
 * The machine's recipe for `--env`: the project, its `verify.environments.<name>`, and where it runs. A string is
 * the refusal to print.
 */
export const environmentFromRecipe = (options: VerifyOptions): Effect.Effect<EnvironmentPort | string> =>
  Effect.gen(function* () {
    const chosen = yield* chooseProject(options.project ?? undefined, registeredProjects)
    if ('refused' in chosen) return chosen.refused.verdict.detail ?? 'no project'
    const state = yield* readProjectEffect(chosen.project)
    if (state === null) return `no project named ${chosen.project} is registered — run lingtai add <owner>/<repo>`
    const resolved = yield* currentRecipeEffect(state)
    const environments = verifyOf(resolved.recipe).environments
    const spec = environments[options.env ?? '']
    if (spec === undefined) {
      const names = Object.keys(environments)
      return (
        `${chosen.project}'s recipe has no environment named ${options.env} under verify.environments — ` +
        (names.length === 0 ? 'it names none' : `it names ${names.join(', ')}`)
      )
    }
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
    const cwd = resolve(root, spec.workdir)
    return (run: Parameters<EnvironmentPort>[0]): Effect.Effect<StartedEnvironment, EnvironmentFailed, Scope.Scope> =>
      startEnvironment(spec, {
        cwd,
        root,
        keep: options.keep,
        signal: run.signal,
        log: run.log,
        onExit: run.died,
      }).pipe(
        Effect.map((e) => ({
          base: e.base,
          seed: e.seed === null ? null : commandSeed(quoted(e.seed), { cwd: e.cwd, env: e.processEnv }),
        })),
      )
  }).pipe(Effect.catch((e) => Effect.succeed(`cannot read the recipe: ${messageOf(e)}`)))

/**
 * Starts the environment in the caller's scope — its release stops it, however the scope closes — and says why
 * it could not as an exit code (2, or 130 when Ctrl+C came first). The whole log goes to
 * `<out>/environment.log`, because `{run:dir}` is removed at stop: that finalizer is registered before the
 * environment's, so it runs after the stop and holds the stop's notes too.
 */
export const enterEnvironment = (
  port: EnvironmentPort,
  run: { signal: AbortSignal; died: (failure: EnvironmentFailed) => void; outDir: string; world: VerifyWorld },
): Effect.Effect<StartedEnvironment | number, never, Scope.Scope> =>
  Effect.gen(function* () {
    const envLog: string[] = []
    yield* Effect.addFinalizer(() =>
      Effect.tryPromise({
        try: () => writeFile(join(run.outDir, 'environment.log'), `${envLog.join('\n')}\n`),
        catch: (e) => e,
      }).pipe(Effect.ignore),
    )
    const started = yield* port({
      signal: run.signal,
      died: run.died,
      log: (line) => {
        envLog.push(line)
        if (!line.startsWith('[')) run.world.err(line)
      },
    }).pipe(Effect.result)
    if (started._tag === 'Success') return started.success
    const f = started.failure
    run.world.err(`environment failure: ${f.step} — ${f.message}`)
    if (f.tail !== '') run.world.err(f.tail)
    run.world.err(`the whole log: ${join(run.outDir, 'environment.log')}`)
    return f.interrupted ? 130 : 2
  })

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  if (s.length === 0) return 0
  return s.length % 2 === 1 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2
}

export function verifyRun(
  options: VerifyOptions,
  world: VerifyWorld = liveWorld,
  /** The environment port; absent, `--env` reads the machine's recipe. A test gives a fake that records its stop. */
  environment?: EnvironmentPort,
): Effect.Effect<number, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
      if ((options.base === null) === (options.env === null)) {
        world.err(
          options.base === null
            ? 'say where the application is: --base <url> for one you started, or --env <name> for a recipe environment'
            : '--base and --env are two answers to one question: give one',
        )
        return 2
      }
      if (options.env !== null && options.seed !== null) {
        world.err('--seed is for --base: an environment brings its own seed (verify.environments.<name>.seed)')
        return 2
      }
      if (options.env === null && (options.project !== null || options.keep)) {
        world.err('--project and --keep are for --env')
        return 2
      }
      let port: EnvironmentPort | null = null
      if (options.env !== null) {
        const found = environment ?? (yield* environmentFromRecipe(options))
        if (typeof found === 'string') {
          world.err(found)
          return 2
        }
        port = found
      }

      const text = yield* Effect.tryPromise({ try: () => readFile(options.script, 'utf8'), catch: (e) => e }).pipe(
        Effect.result,
      )
      if (text._tag === 'Failure') {
        world.err(`cannot read ${options.script}: ${messageOf(text.failure)}`)
        return 2
      }
      const parsed = parseScript(text.success)
      if (!parsed.ok) {
        for (const r of parsed.refusals) world.err(`${options.script}:${r.line ?? 0}: ${r.reason}`)
        return 2
      }

      const outDir =
        options.out ??
        (yield* Effect.tryPromise({ try: () => mkdtemp(join(tmpdir(), 'lingtai-verify-')), catch: (e) => e }))
      const results = yield* prepareResultsDir(outDir).pipe(Effect.result)
      if (results._tag === 'Failure') {
        world.err(results.failure.message)
        return 2
      }

      // Ctrl+C: `entry.ts` does not interrupt the fiber, so a listener of our own aborts the run, which
      // closes its use case, its context (saving the trace) and the browser through this scope. Installed before
      // the environment starts: before this point Ctrl+C takes Node's default and a detached group outlives it.
      const abort = new AbortController()
      // SIGTERM and SIGHUP too: Node's default for them ends the process without closing this scope.
      const onSignal = (): void => abort.abort()
      const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          for (const s of signals) process.on(s, onSignal)
        }),
        () =>
          Effect.sync(() => {
            for (const s of signals) process.off(s, onSignal)
          }),
      )
      let died: EnvironmentFailed | null = null
      const onDied = (failure: EnvironmentFailed): void => {
        died = failure
        abort.abort()
      }

      const browser = yield* launchBrowser().pipe(Effect.result)
      if (browser._tag === 'Failure') {
        world.err(browser.failure.message)
        return 2
      }

      let base = options.base ?? ''
      let seedPort: Seed | null = options.seed === null ? null : commandSeed(options.seed)
      if (port !== null) {
        const started = yield* enterEnvironment(port, { signal: abort.signal, died: onDied, outDir, world })
        if (typeof started === 'number') return started
        base = started.base
        seedPort = started.seed
      }

      const runtime = yield* Effect.try({ try: () => createRuntime('claude-code', { tools: 'none' }), catch: (e) => e })
      const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      const chatId = `verify-${stamp}`
      // Once per run: `prepare` empties and recreates the directory every time it is called.
      const where = yield* prepare(chatId)
      yield* Effect.addFinalizer(() =>
        Effect.tryPromise({ try: () => rm(chatDir(chatId), { recursive: true, force: true }), catch: (e) => e }).pipe(
          Effect.ignore,
        ),
      )

      // The look runtime may read this run's results directory and nothing else. `realpath` once: on macOS the
      // temp directory is a symlink, and the flag, the allow rule and the prompt must all say the same string.
      const realResults = yield* Effect.tryPromise({ try: () => realpath(results.success), catch: (e) => e })
      const lookRuntime = yield* Effect.try({
        try: () => createRuntime('claude-code', { tools: { read: realResults } }),
        catch: (e) => e,
      })
      const lookChatId = `verify-${stamp}-look`
      // `prepare` writes the deny-all file; the reader's own replaces it before any call.
      const lookWhere = yield* prepare(lookChatId)
      yield* Effect.addFinalizer(() =>
        Effect.tryPromise({
          try: () => rm(chatDir(lookChatId), { recursive: true, force: true }),
          catch: (e) => e,
        }).pipe(Effect.ignore),
      )
      yield* Effect.tryPromise({
        try: () => writeFile(lookWhere.settingsPath, `${JSON.stringify(readerSettings(realResults), null, 2)}\n`),
        catch: (e) => e,
      })

      const byModel = new Map<string, { calls: number; usd: number; unpriced: number }>()
      const latencies: number[] = []
      const summary = yield* runScript(parsed.useCases, {
        browser: browser.success,
        model: runtimeModel(runtime, where, runnableEnv({}), {
          runtime: lookRuntime,
          where: lookWhere,
          results: realResults,
        }),
        ...(seedPort === null ? {} : { seed: seedPort }),
        spent: (r) =>
          Effect.sync(() => {
            const m = byModel.get(r.model) ?? { calls: 0, usd: 0, unpriced: 0 }
            m.calls += 1
            latencies.push(r.ms)
            if (r.costUsd === null) m.unpriced += 1
            else m.usd += r.costUsd
            byModel.set(r.model, m)
          }),
        stash: fsStash(realResults),
        write: fsResultWriter(results.success, options.script),
        base,
        signal: abort.signal,
        runStamp: stamp,
      })

      for (const r of summary.results) {
        world.log(`${r.status.padEnd(7)} ${r.name}${r.message === null ? '' : ` — ${r.message}`}`)
      }
      const spend = [...byModel.entries()].map(
        ([model, m]) =>
          `${m.calls} ${model} call${m.calls === 1 ? '' : 's'} $${m.usd.toFixed(4)}${m.unpriced > 0 ? ` (${m.unpriced} unpriced)` : ''}`,
      )
      world.log(
        `${spend.length === 0 ? '0 model calls' : spend.join(', ')}, ` +
          `${(median(latencies) / 1000).toFixed(1)}s median, ${(latencies.reduce((a, b) => a + b, 0) / 1000).toFixed(1)}s total`,
      )
      const path = join(outDir, 'allure-results')
      if (summary.end === 'interrupted') world.log(`interrupted — results so far in ${path}`)
      if (summary.end === 'unreachable') world.err(`base not reachable: ${base}`)
      world.log(`results: ${path}`)
      world.log(`npx allure serve ${path}`)
      // The application ended under the run: whatever the use cases said was said about a dead or wrong server.
      const gone = died as EnvironmentFailed | null
      if (gone !== null) {
        world.err(`environment failure: ${gone.step} — ${gone.message}`)
        if (gone.tail !== '') world.err(gone.tail)
        return 2
      }
      return exitCodeOf(summary)
    }),
  )
}
