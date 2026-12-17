/**
 * `lingtai verify run <cases> --base <url>` (ADR 0132): the claude-code runtime as the model port, the
 * Ctrl+C, and what is printed. The runner is `@lingtai/verify`'s.
 *
 * Imported lazily by the command, and `playwright` lazily inside the adapter.
 */
import { execFileSync } from 'node:child_process'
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
  exitCodeOf,
  fsResultWriter,
  fsStash,
  STEP_MODEL,
  parseSentences,
  prepareResultsDir,
  readSteps,
  resolve as resolveSteps,
  runCases,
  settleWriteBack,
  stepsPathOf,
  translateMissing,
} from '@lingtai/verify'
import { type EnvironmentFailed, startEnvironment } from '@lingtai/verify/environment'
import { launchBrowser } from '@lingtai/verify/playwright'
import { Cause, Effect, Exit, Scope } from 'effect'

import { chatDir, prepare, readerSettings } from './discuss.ts'
import { renderNextColon, symbol, table } from './output.ts'
import { chooseProject, registeredProjects } from './pr.ts'
import { placeSteps } from './steps-file.ts'
import { livePrint, printOf, type VerifyPrint } from './verify-print.ts'

export interface VerifyOptions {
  cases: string
  /** The application somebody started by hand; exactly one of `base` and `env` is set. */
  base: string | null
  /** The name of a `verify.environments` entry of the machine's recipe: set up, run against, stopped. */
  env: string | null
  /** The project `--env` reads the recipe of; null is the only registered one. */
  project: string | null
  /** Keep the environment's `{run:dir}` instead of removing it at stop. */
  keep: boolean
  /** `--seed` is gone (0132 §12); a value here is refused before anything starts. */
  seed: string | null
  /** The directory the results directory goes into; null is a new one under the system temp. */
  out: string | null
  /** `--env` in the current checkout instead of a worktree of its own (#1829). */
  here?: boolean
}

/** Where `verifyRun` reads and writes when the cases are read from somewhere other than `options.cases` (#1829). */
export interface RunPlace {
  /** The cases file to read: in the worktree, where `options.cases` names the person's own path. */
  casesPath?: string
  /** The worktree's copy of the translation, read when the checkout has none; the write-back is always the checkout's. */
  stepsFallback?: string
  /** The command's own abort, whose signals the caller already took: no listener of our own. */
  abort?: AbortController
}

export interface VerifyWorld {
  log: (line: string) => void
  err: (line: string) => void
  /** How lines are set apart (#1726); absent is plain text. */
  print?: VerifyPrint
  /** The terminal's width for the results table; absent is a stream never folded. */
  columns?: number
}

export const liveWorld: VerifyWorld = {
  log: (l) => console.log(l),
  err: (l) => console.error(l),
  print: livePrint(),
  ...(process.stdout.columns === undefined ? {} : { columns: process.stdout.columns }),
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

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

/** What an environment gives a run: where the application is. */
export interface StartedEnvironment {
  base: string
  /** The environment's `reset` as a step, or null when it declares none. */
  reset?: Effect.Effect<void, EnvironmentFailed> | null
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

/** What a recipe says about verification: where the checkout is, its environments, and its seeds. */
export interface RecipeFacts {
  project: string
  /** `git rev-parse --show-toplevel`: the seeds are read from this checkout. */
  root: string
  environments: ReturnType<typeof verifyOf>['environments']
  /** `verify.seeds`, relative to `root`. */
  seeds: string
  seedModel: string
}

/** The project and its recipe's verify block. A string is the refusal to print. */
export const recipeOf = (project: string | null, at?: string): Effect.Effect<RecipeFacts | string> =>
  Effect.gen(function* () {
    const chosen = yield* chooseProject(project ?? undefined, registeredProjects)
    if ('refused' in chosen) return chosen.refused.verdict.detail ?? 'no project'
    const state = yield* readProjectEffect(chosen.project)
    if (state === null) return `no project named ${chosen.project} is registered — run lingtai add <owner>/<repo>`
    const resolved = yield* currentRecipeEffect(state)
    const verify = verifyOf(resolved.recipe)
    // A throw inside a generator is a defect, which `Effect.catch` below does not see; outside a checkout git fails.
    const root =
      at ??
      (yield* Effect.try({
        try: () => execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim(),
        catch: (e) => e,
      }))
    return {
      project: chosen.project,
      root,
      environments: verify.environments,
      seeds: verify.seeds,
      seedModel: verify.seedModel,
    }
  }).pipe(Effect.catch((e) => Effect.succeed(`cannot read the recipe: ${messageOf(e)}`)))

/**
 * The machine's recipe for `--env`: the project, its `verify.environments.<name>`, and where it runs. A string is
 * the refusal to print.
 */
export const environmentFromRecipe = (options: VerifyOptions, at?: string): Effect.Effect<EnvironmentPort | string> =>
  Effect.gen(function* () {
    const facts = yield* recipeOf(options.project, at)
    if (typeof facts === 'string') return facts
    const spec = facts.environments[options.env ?? '']
    if (spec === undefined) {
      const names = Object.keys(facts.environments)
      return (
        `${facts.project}'s recipe has no environment named ${options.env} under verify.environments — ` +
        (names.length === 0 ? 'it names none' : `it names ${names.join(', ')}`)
      )
    }
    const root = facts.root
    const cwd = resolve(root, spec.workdir)
    return (run: Parameters<EnvironmentPort>[0]): Effect.Effect<StartedEnvironment, EnvironmentFailed, Scope.Scope> =>
      startEnvironment(spec, {
        cwd,
        root,
        keep: options.keep,
        signal: run.signal,
        log: run.log,
        onExit: run.died,
      }).pipe(Effect.map((e) => ({ base: e.base, reset: e.reset })))
  })

/** What `enterEnvironment` hands back: where the application is, and how the next case gets a clean start. */
export interface EnteredEnvironment {
  base: string
  /**
   * Before every case but the first: `reset` when the environment declares one, else a restart — and a `reset` that
   * fails is a restart too. Answers where the application is now; only a restart that fails is a failure.
   */
  between: (next: number) => Effect.Effect<{ base: string }, EnvironmentFailed>
}

/**
 * Starts the environment in a scope of its own, owned by the caller's: its release stops it, however the caller's
 * scope closes — an interruption while the start waits for readiness included — and says why it could not as an
 * exit code (2, or 130 when Ctrl+C came first). A restart between cases closes that scope and opens another. The
 * whole log goes to `<out>/environment.log`, because `{run:dir}` is removed at stop: that finalizer is registered
 * before the environment's, so it runs after the stop and holds the stop's notes too.
 */
export const enterEnvironment = (
  port: EnvironmentPort,
  run: {
    signal: AbortSignal
    died: (failure: EnvironmentFailed) => void
    outDir: string
    world: VerifyWorld
    /** Set under `--here`: said after a start that failed. */
    here?: boolean
  },
): Effect.Effect<EnteredEnvironment | number, never, Scope.Scope> =>
  Effect.gen(function* () {
    const envLog: string[] = []
    yield* Effect.addFinalizer(() =>
      Effect.tryPromise({
        try: () => writeFile(join(run.outDir, 'environment.log'), `${envLog.join('\n')}\n`),
        catch: (e) => e,
      }).pipe(Effect.ignore),
    )
    // Owned the moment it exists: made and recorded uninterruptibly, closed by the finalizer below.
    let live: Scope.Closeable | null = null
    yield* Effect.addFinalizer(() => (live === null ? Effect.void : Scope.close(live, Exit.void)))
    const open: Effect.Effect<StartedEnvironment, EnvironmentFailed> = Effect.gen(function* () {
      const scope = yield* Effect.uninterruptible(
        Scope.make().pipe(Effect.tap((made) => Effect.sync(() => void (live = made)))),
      )
      const opened = yield* port({
        signal: run.signal,
        died: run.died,
        log: (line) => {
          envLog.push(line)
          if (!line.startsWith('[')) run.world.err(line)
        },
      }).pipe(Effect.provideService(Scope.Scope, scope), Effect.result)
      if (opened._tag === 'Failure') {
        // Closed here so that `clean` runs for a start that failed partway.
        yield* Scope.close(scope, Exit.void)
        return yield* Effect.fail(opened.failure)
      }
      return opened.success
    })
    const started = yield* open.pipe(Effect.result)
    if (started._tag === 'Failure') {
      const f = started.failure
      const p = printOf(run.world).err
      run.world.err(`${p.fail('environment failure')}: ${f.step} — ${f.message}`)
      if (f.tail !== '') run.world.err(p.gutter(f.tail))
      run.world.err(p.closing(`the whole log: ${join(run.outDir, 'environment.log')}`, true))
      if (run.here === true)
        run.world.err(
          'it ran in the current checkout because of --here; without the flag `verify run --env` uses a worktree of its own',
        )
      return f.interrupted ? 130 : 2
    }
    let current = started.success
    const between = (_next: number): Effect.Effect<{ base: string }, EnvironmentFailed> =>
      Effect.gen(function* () {
        if (current.reset != null) {
          const reset = yield* current.reset.pipe(Effect.result)
          if (reset._tag === 'Success') return { base: current.base }
          if (reset.failure.interrupted) return yield* Effect.fail(reset.failure)
          envLog.push(`reset failed (${reset.failure.message}); restarting the environment`)
        }
        // Stopped first, so that the next instance can take the old one's numbered ports again.
        if (live !== null) yield* Scope.close(live, Exit.void)
        current = yield* open
        return { base: current.base }
      })
    return { base: current.base, between }
  })

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  if (s.length === 0) return 0
  return s.length % 2 === 1 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2
}

/** Model calls counted per model: how many, what they cost, and how many came back unpriced. */
export type Spend = Map<string, { calls: number; usd: number; unpriced: number }>

/** The model calls and what they cost, and how long they took: the last line a verify command prints. */
export const spendLine = (byModel: Spend, latencies: number[]): string => {
  const spend = [...byModel.entries()].map(
    ([model, m]) =>
      `${m.calls} ${model} call${m.calls === 1 ? '' : 's'} $${m.usd.toFixed(4)}${m.unpriced > 0 ? ` (${m.unpriced} unpriced)` : ''}`,
  )
  return (
    `${spend.length === 0 ? '0 model calls' : spend.join(', ')}, ` +
    `${(median(latencies) / 1000).toFixed(1)}s median, ${(latencies.reduce((a, b) => a + b, 0) / 1000).toFixed(1)}s total`
  )
}

export function verifyRun(
  options: VerifyOptions,
  world: VerifyWorld = liveWorld,
  /** The environment port; absent, `--env` reads the machine's recipe. A test gives a fake that records its stop. */
  environment?: EnvironmentPort,
  /** Where the cases are read from and who owns the signals: the worktree path of #1829. */
  place: RunPlace = {},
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
      if (options.seed !== null) {
        world.err('--seed is gone: a seed is a directory under verify.seeds with a SEED.md')
        return 2
      }
      if (options.env === null && (options.project !== null || options.keep || options.here === true)) {
        world.err('--project, --keep and --here are for --env')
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

      const text = yield* Effect.tryPromise({
        try: () => readFile(place.casesPath ?? options.cases, 'utf8'),
        catch: (e) => e,
      }).pipe(Effect.result)
      if (text._tag === 'Failure') {
        world.err(`cannot read ${options.cases}: ${messageOf(text.failure)}`)
        return 2
      }
      const parsed = parseSentences(text.success)
      if (!parsed.ok) {
        for (const r of parsed.refusals) world.err(`${options.cases}:${r.line ?? 0}: ${r.reason}`)
        return 2
      }
      // The translation beside the cases (0132 §2). An absent file is no entries; one that cannot be read is
      // never overwritten.
      const stepsPath = stepsPathOf(options.cases)
      const readSteps_ = (path: string) =>
        Effect.tryPromise({ try: () => readFile(path, 'utf8'), catch: (e) => e }).pipe(Effect.result)
      let stepsText = yield* readSteps_(stepsPath)
      // What the write-back's merge may treat as the checkout file's contents before the model call: nothing, when
      // the entries came from the worktree's copy, since the file the merge reads and writes is the checkout's.
      let fromCheckout = true
      // Written back to the checkout, never the worktree (it is removed): a checkout with none reads the base's copy.
      if (
        stepsText._tag === 'Failure' &&
        (stepsText.failure as NodeJS.ErrnoException).code === 'ENOENT' &&
        place.stepsFallback !== undefined
      ) {
        stepsText = yield* readSteps_(place.stepsFallback)
        fromCheckout = false
      }
      if (stepsText._tag === 'Failure' && (stepsText.failure as NodeJS.ErrnoException).code !== 'ENOENT') {
        world.err(`cannot read ${stepsPath}: ${messageOf(stepsText.failure)}`)
        return 2
      }
      const stepsRead = readSteps(stepsText._tag === 'Success' ? stepsText.success : null)
      if (!stepsRead.ok) {
        world.err(`cannot read ${stepsPath}: ${stepsRead.reason}`)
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
      const abort = place.abort ?? new AbortController()
      // SIGTERM and SIGHUP too: Node's default for them ends the process without closing this scope.
      const onSignal = (): void => abort.abort()
      const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
      if (place.abort === undefined)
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
      let between: ((next: number) => Effect.Effect<{ base: string }, EnvironmentFailed>) | undefined
      if (port !== null) {
        const started = yield* enterEnvironment(port, {
          signal: abort.signal,
          died: onDied,
          outDir,
          world,
          here: options.here === true,
        })
        if (typeof started === 'number') return started
        base = started.base
        between = (next) => started.between(next).pipe(Effect.tap((now) => Effect.sync(() => void (base = now.base))))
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
      const model = runtimeModel(runtime, where, runnableEnv({}), {
        runtime: lookRuntime,
        where: lookWhere,
        results: realResults,
      })
      // A sentence with no entry is translated once, in one call over the file, and written back: the next run
      // reads it. Entries are added and never pruned; the file is a person's.
      let writeFailed = false
      const translated = yield* translateMissing(
        { model, modelName: STEP_MODEL, signal: abort.signal },
        text.success,
        parsed.useCases,
        stepsRead.entries,
      )
      let entries = translated.entries
      if (translated.calls > 0) {
        const m = byModel.get(STEP_MODEL) ?? { calls: 0, usd: 0, unpriced: 0 }
        m.calls += translated.calls
        if (translated.costUsd === null) m.unpriced += translated.calls
        else m.usd += translated.costUsd
        byModel.set(STEP_MODEL, m)
        // Two hand runs at once take turns on a lock file made with `wx`; inside it the file is read as it is now,
        // the translations are laid over it, and the result is put in its place. An editor's save does not take the
        // lock, so the file is taken aside for an instant by rename, what was taken is compared with what the merge
        // was made over, and a difference is somebody's save that is put back and merged over. A failed save leaves
        // the person's file where it was. A save is preserved unless an editor writes through a descriptor it opened
        // before the rename: that save goes with the file taken aside, and is accepted (see `steps-file.ts`).
        const lockPath = `${stepsPath}.lock`
        const tmp = `${stepsPath}.${stamp}.tmp`
        const saved = yield* Effect.gen(function* () {
          let held = false
          for (let attempt = 0; attempt < 50 && !held; attempt++) {
            held = yield* Effect.tryPromise({
              try: () => writeFile(lockPath, `${process.pid}\n`, { flag: 'wx' }),
              catch: (e) => e,
            }).pipe(
              Effect.as(true),
              Effect.catch((e) =>
                (e as NodeJS.ErrnoException).code === 'EEXIST'
                  ? Effect.sleep('100 millis').pipe(Effect.as(false))
                  : Effect.fail(e),
              ),
            )
          }
          if (!held)
            return yield* Effect.fail(new Error(`${lockPath} is held by another run; remove it if none is running`))
          return yield* placeSteps({
            stepsPath,
            tmp,
            aside: `${stepsPath}.${stamp}.aside`,
            merge: (current) =>
              settleWriteBack(parsed.useCases, fromCheckout ? stepsRead.entries : [], current, translated.entries),
          }).pipe(
            Effect.ensuring(
              Effect.tryPromise({ try: () => rm(tmp, { force: true }), catch: (e) => e }).pipe(
                Effect.ignore,
                Effect.andThen(
                  Effect.tryPromise({ try: () => rm(lockPath, { force: true }), catch: (e) => e }).pipe(Effect.ignore),
                ),
              ),
            ),
          )
        }).pipe(Effect.result)
        if (saved._tag === 'Failure') {
          // The translation is not kept, so the next run pays for it again and `build` still lacks it: not a pass.
          world.err(`cannot write ${stepsPath}: ${messageOf(saved.failure)}`)
          writeFailed = true
        } else entries = saved.success
        for (const r of translated.refused) world.err(`${options.cases}:${r.line}: not translated: ${r.why}`)
      }
      const summary = yield* runCases(resolveSteps(parsed.useCases, entries), {
        browser: browser.success,
        model,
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
        write: fsResultWriter(results.success, options.cases),
        base,
        signal: abort.signal,
        runStamp: stamp,
        ...(between === undefined ? {} : { between }),
      })

      const po = printOf(world).out
      const pe = printOf(world).err
      const mark = (status: string): string =>
        status === 'passed'
          ? symbol.pass(po.ink)
          : status === 'failed' || status === 'broken'
            ? symbol.fail(po.ink)
            : ''
      for (const line of table(
        ['', 'status', 'use case', 'message'],
        summary.results.map((r) => [mark(r.status), r.status, r.name, r.message ?? '']),
        { columns: world.columns, ink: po.ink },
      ))
        world.log(line)
      const path = join(outDir, 'allure-results')
      // The application ended under the run: whatever the use cases said was said about a dead or wrong server.
      const gone = died as EnvironmentFailed | null
      const said = (): void => {
        if (summary.end === 'interrupted') world.log(`interrupted — results so far in ${path}`)
        if (summary.end === 'unreachable') world.err(`base not reachable: ${base}`)
        if (summary.end === 'environment' && summary.failure !== undefined) {
          world.err(`${pe.fail('environment failure')}: ${summary.failure.step} — ${summary.failure.message}`)
          if (summary.failure.tail !== '') world.err(pe.gutter(summary.failure.tail))
        }
      }
      const goneSaid = (): void => {
        if (gone === null) return
        world.err(`${pe.fail('environment failure')}: ${gone.step} — ${gone.message}`)
        if (gone.tail !== '') world.err(pe.gutter(gone.tail))
      }
      said()
      goneSaid()
      world.log(po.closing(spendLine(byModel, latencies), true))
      world.log(po.closing(`results: ${path}`))
      world.log(renderNextColon(`npx allure serve ${path}`, po.ink))
      if (gone !== null || writeFailed) return 2
      return exitCodeOf(summary)
    }),
  )
}
