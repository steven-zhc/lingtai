/**
 * The machine a `verify:` action runs a ticket's script on (#1648, ADR 0132): one fresh environment from the
 * recipe, one browser, the claude-code runtime for the model calls, and the results as the action reads them.
 *
 * It is `lingtai verify run --env`'s own composition (`verify.ts`) with the printing taken out: `runScript` is
 * `@lingtai/verify`'s, and the outcomes it hands each use case are what the action judges, so nothing here reads
 * `allure-results/` back — the same outcome is written there for a person and mapped here for the action. Never
 * fails: whatever stops a run from being read — the browser, the environment, a write — is `EnvironmentFailed`.
 * An abort or a drain is `Interrupted`, which the action turns into an interruption and never a verdict.
 */
import { execFile } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'

import type {
  ActionSpent,
  VerifyMachine,
  VerifyMachineRequest,
  VerifyRunAnswer,
  VerifyStepRead,
  VerifyUseCaseRead,
} from '@lingtai/actions'
import { createRuntime, type Runtime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import {
  forgetGroup,
  forgetPending,
  groupsDirOf,
  recordGroup,
  recordPending,
} from '@lingtai/conductor/environment-groups'
import { DEFAULT_SEED_MODEL } from '@lingtai/recipe'
import {
  type Model,
  type ModelAnswer,
  type ResultWriter,
  type Seed,
  type SeedShell,
  type Spent,
  type UseCaseOutcome,
  SeedFailed,
  SeedFiles,
  fsStash,
  makeSeedPort,
  prepareResultsDir,
  readSeeds,
  runScript,
  toAllure,
} from '@lingtai/verify'
import {
  type EnvironmentFailed,
  type GroupHooks,
  type RunningEnvironment,
  durationMs,
  startEnvironment,
} from '@lingtai/verify/environment'
import { launchBrowser } from '@lingtai/verify/playwright'
import { Cause, Effect, Exit, Scope } from 'effect'

import { chatDir, prepare, readerSettings } from './discuss.ts'
import { type SeedShellContext, diskSeedFiles, makeSeedShell, sandboxHere } from './seed-shell.ts'
import { runtimeModel } from './verify.ts'

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const asError = (e: unknown): Error => new Error(messageOf(e))

/** The first of `<round>-1`, `<round>-2`, … that this call made: the exclusive `mkdir` is the claim (design 1648 §6). */
const claimDir = (runDir: string, round: number): Effect.Effect<string, Error> =>
  Effect.gen(function* () {
    yield* Effect.tryPromise({ try: () => mkdir(runDir, { recursive: true }), catch: asError })
    for (let k = 1; ; k++) {
      const dir = join(runDir, `${round}-${k}`)
      const made = yield* Effect.tryPromise({ try: () => mkdir(dir), catch: (e) => e as NodeJS.ErrnoException }).pipe(
        Effect.result,
      )
      if (made._tag === 'Success') return dir
      if (made.failure.code !== 'EEXIST') return yield* Effect.fail(asError(made.failure))
    }
  })

/** One use case as the action reads it, with each step's screenshot as the path it was written to. */
export const readOf = (outcome: UseCaseOutcome, screenshots: ReadonlyArray<string | null>): VerifyUseCaseRead => ({
  name: outcome.name,
  line: outcome.line,
  status: outcome.status,
  message: outcome.message,
  steps: outcome.steps.map((s, i): VerifyStepRead => ({
    line: s.line,
    name: s.name,
    status: s.status,
    message: s.message,
    screenshot: screenshots[i] ?? null,
    ...(s.look === undefined ? {} : { look: { verdict: s.look.verdict, reason: s.look.reason, model: s.look.model } }),
  })),
})

/**
 * Why a model call that decides a verdict did not answer, when the reason is the runtime's and not the page's: an
 * account limit, a crash, a timeout, a spend bound. `null` for an answer, and for the ones that are a verdict about
 * the page — an answer outside the schema, and the machine's own refusal of a path. A `look:` is an observation that
 * always passes (ADR 0132 §10), so a call that read a screenshot is never asked about here.
 */
export const unavailableOf = (answer: ModelAnswer, read: string | undefined): string | null => {
  if (read !== undefined || answer.answer !== null || answer.failure === null) return null
  const kind = answer.failure.split(':', 1)[0]
  if (kind === 'no-structured-answer' || kind === 'refused' || kind === 'permission-denied') return null
  return answer.failure
}

/**
 * The three stops carry the use cases that finished before the stop: their results are already written and their
 * `look:` observations are owed to the log whatever stopped the run after them (#1649).
 */
const locked = (said: string, completed: readonly VerifyUseCaseRead[] = []): VerifyRunAnswer => ({
  _tag: 'Locked',
  said,
  completed,
})

const environmentFailed = (said: string, completed: readonly VerifyUseCaseRead[] = []): VerifyRunAnswer => ({
  _tag: 'EnvironmentFailed',
  said,
  completed,
})

const interrupted = (completed: readonly VerifyUseCaseRead[] = []): VerifyRunAnswer => ({
  _tag: 'Interrupted',
  completed,
})

const failureSaid = (f: EnvironmentFailed): string => `${f.step} — ${f.message}${f.tail === '' ? '' : `\n${f.tail}`}`

/** What the machine reaches for outside itself, so that a test hands in a script run that needs no browser or model. */
export interface MachineParts {
  readonly launchBrowser: typeof launchBrowser
  readonly startEnvironment: typeof startEnvironment
  readonly runScript: typeof runScript
  /** When a seed's leader started, as `ps` says it; the real one unless a test has no `ps` to ask. */
  readonly startedOf?: (pid: number) => string | null
  /** The model port over the runtime that answers `do:` and `check:`, and the one that may read `results`. */
  readonly model: (
    ask: { runtime: Runtime; where: Where },
    look: { runtime: Runtime; where: Where },
    results: string,
  ) => Model
  /** The shell a `given:` line's commands run in; the real one is Lingtai run again as a one-shot srt, one process per command (#1698). */
  readonly seedShell?: (context: SeedShellContext) => Effect.Effect<SeedShell, SeedFailed>
  /** Whether this host can sandbox, asked before the first command: a host that cannot never runs the shell unsandboxed. */
  readonly sandboxHere?: Effect.Effect<void, { message: string }>
  /** Where the seeds are read from; the real one is the disk. */
  readonly seedFiles?: typeof diskSeedFiles
}

type Where = { cwd: string; settingsPath: string }

const realParts: MachineParts = {
  launchBrowser,
  startEnvironment,
  runScript,
  seedShell: makeSeedShell,
  sandboxHere,
  seedFiles: diskSeedFiles,
  model: (ask, look, results) => runtimeModel(ask.runtime, ask.where, runnableEnv({}), { ...look, results }),
}

export const makeVerifyMachine =
  (parts: MachineParts): VerifyMachine =>
  (request: VerifyMachineRequest) => {
    // Outside the run, so a failure of any kind after a use case finished still hands back what finished.
    const reads: VerifyUseCaseRead[] = []
    return Effect.scoped(
      Effect.gen(function* () {
        // Before an environment is started: a run, and the rerun of a red, begin only where nothing is locked.
        const lockedAtStart = request.locked === undefined ? null : yield* request.locked()
        if (lockedAtStart !== null)
          return locked(`the run was stopped unfinished: the project is locked — ${lockedAtStart}`)
        const dir = yield* claimDir(request.runDir, request.round)
        const results = yield* prepareResultsDir(dir)
        // Whose commit these results are (#1651): the board compares it with the commit its verdicts are about, because
        // a verdict can exist without this directory (the script unreadable) and a head can move without a round.
        yield* Effect.tryPromise({
          try: () =>
            new Promise<string>((done, fail) =>
              execFile('git', ['rev-parse', 'HEAD'], { cwd: request.worktree }, (err, out) =>
                err === null ? done(out.trim()) : fail(err),
              ),
            ).then((sha) => writeFile(join(dir, 'commit'), `${sha}\n`)),
          catch: asError,
        }).pipe(Effect.ignore)
        const abort = new AbortController()
        const onAbort = (): void => abort.abort()
        request.signal?.addEventListener('abort', onAbort, { once: true })
        yield* Effect.addFinalizer(() => Effect.sync(() => request.signal?.removeEventListener('abort', onAbort)))
        if (request.signal?.aborted) abort.abort()

        // **A seed model is asked for before anything is started** (#1698): a recipe that names a model the runtime does
        // not have, however well formed its id, ends the run here as an environment failure, and costs one tiny call
        // and not an environment set up and a `given:` line begun. The call is billed as every other one is.
        // Only a script with a `given:` line uses a seed, so only that script needs the model asked about.
        if (request.seeds !== undefined && request.useCases.some((uc) => uc.steps.some((st) => st.kind === 'given'))) {
          const seedModel = request.seedModel ?? DEFAULT_SEED_MODEL
          const probeId = `verify-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-probe`
          const probeWhere = yield* prepare(probeId)
          yield* Effect.addFinalizer(() =>
            Effect.tryPromise({
              try: () => rm(chatDir(probeId), { recursive: true, force: true }),
              catch: (e) => e,
            }).pipe(Effect.ignore),
          )
          const probeRuntime = createRuntime('claude-code', { tools: 'none' })
          // The probe spends money as every ask does, so a lock set since the start check (the day's ceiling, a pause)
          // and an abort stop it before it is dispatched.
          if (abort.signal.aborted) return interrupted()
          const lockedBeforeProbe = request.locked === undefined ? null : yield* request.locked()
          if (lockedBeforeProbe !== null)
            return locked(`the run was stopped unfinished: the project is locked — ${lockedBeforeProbe}`)
          const t0 = Date.now()
          const probed = yield* parts
            .model({ runtime: probeRuntime, where: probeWhere }, { runtime: probeRuntime, where: probeWhere }, results)
            .ask({
              prompt: 'Answer with ok set to true.',
              schema: {
                type: 'object',
                properties: { ok: { type: 'boolean' } },
                required: ['ok'],
              },
              model: seedModel,
              signal: abort.signal,
              callId: `verify:${probeId}`,
            })
          const at = request.useCases[0]
          yield* Effect.uninterruptible(
            request.spent(at === undefined ? { useCase: '', line: 0 } : { useCase: at.name, line: at.line }, {
              runtime: 'claude-code',
              turns: 0,
              durationMs: Math.round(Date.now() - t0),
              usage: Array.isArray(probed.usage) ? (probed.usage as ActionSpent['usage']) : [],
              costUsd: probed.costUsd,
            }),
          )
          // A cancelled probe answers `aborted: …`, which says nothing about the model.
          if (abort.signal.aborted) return interrupted()
          const why = unavailableOf(probed, undefined)
          if (why !== null)
            return environmentFailed(
              `verify.seedModel "${seedModel}" is not available to the claude-code runtime: ${why}`,
            )
        }

        let died: EnvironmentFailed | null = null
        const browser = yield* parts.launchBrowser()
        const root = request.worktree
        const envLog: string[] = []
        yield* Effect.addFinalizer(() =>
          Effect.tryPromise({
            try: () => writeFile(join(dir, 'environment.log'), `${envLog.join('\n')}\n`),
            catch: (e) => e,
          }).pipe(Effect.ignore),
        )

        // The environment's process groups are written down where a restart reads them, before anything else can
        // happen to this process: `SIGKILL` runs no finalizer, and the claim names the worker and never a group.
        // An environment that cannot be recorded is not run: it stops, and the run is an environment failure.
        const groups = groupsDirOf(request.runDir)
        let unrecorded: string | null = null
        // One instance of the environment has a scope of its own, so that a restart between cases can stop it (and
        // run its `clean`) before the next is started. Every instance shares the hooks and the log.
        interface Instance {
          readonly environment: RunningEnvironment
          readonly scope: Scope.Closeable
        }
        const startOptions = {
          cwd: resolve(root, request.definition.workdir),
          root,
          signal: abort.signal,
          log: (line: string) => envLog.push(line),
          onExit: (failure: EnvironmentFailed) => {
            died = failure
            abort.abort()
          },
          onSpawning: (spawning: { step: string; tmp: string }) => recordPending(groups, spawning),
          onSpawned: (step: string) => {
            try {
              forgetPending(groups, step)
            } catch {
              // A pending record left beside a recorded group is read by `reconcile` as the group's own.
            }
          },
          onGroup: (group: Parameters<NonNullable<GroupHooks['onGroup']>>[0]) => {
            try {
              recordGroup(groups, group)
            } catch (e) {
              unrecorded ??= messageOf(e)
              abort.abort()
            }
          },
          onGroupGone: (pgid: number) => {
            try {
              forgetGroup(groups, pgid)
            } catch {
              // A record left behind names a group that is gone; `reconcile` says so and removes it.
            }
          },
        }
        // The scope of the instance being opened or in use. It is owned the moment it exists: made and recorded
        // uninterruptibly, and closed by the finalizer below, so an interruption or a defect while the start waits
        // for readiness still stops the process, removes `{run:dir}` and runs `clean`.
        let liveScope: Scope.Closeable | null = null
        yield* Effect.addFinalizer(() => (liveScope === null ? Effect.void : Scope.close(liveScope, Exit.void)))
        const openInstance: Effect.Effect<Instance, EnvironmentFailed> = Effect.gen(function* () {
          const scope = yield* Effect.uninterruptible(
            Scope.make().pipe(Effect.tap((made) => Effect.sync(() => void (liveScope = made)))),
          )
          const opened = yield* parts
            .startEnvironment(request.definition, startOptions)
            .pipe(Effect.provideService(Scope.Scope, scope), Effect.result)
          if (opened._tag === 'Failure') {
            // Closed here so that `clean` runs for a start that failed partway.
            yield* Scope.close(scope, Exit.void)
            return yield* Effect.fail(opened.failure)
          }
          return { environment: opened.success, scope } satisfies Instance
        })
        let instance: Instance | null = null
        const started = yield* openInstance.pipe(Effect.result)
        if (started._tag === 'Success') instance = started.success
        if (unrecorded !== null)
          return environmentFailed(`the environment's process group could not be recorded: ${unrecorded}`)
        if (started._tag === 'Failure') {
          return started.failure.interrupted
            ? ({ _tag: 'Interrupted' } satisfies VerifyRunAnswer)
            : environmentFailed(failureSaid(started.failure))
        }
        let environment: RunningEnvironment = started.success.environment

        const runtime = createRuntime('claude-code', { tools: 'none' })
        const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
        const chatId = `verify-${stamp}`
        const where = yield* prepare(chatId)
        yield* Effect.addFinalizer(() =>
          Effect.tryPromise({ try: () => rm(chatDir(chatId), { recursive: true, force: true }), catch: (e) => e }).pipe(
            Effect.ignore,
          ),
        )
        const realResults = yield* Effect.tryPromise({ try: () => realpath(results), catch: (e) => e })
        const lookRuntime = createRuntime('claude-code', { tools: { read: realResults } })
        const lookChatId = `verify-${stamp}-look`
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

        // **A model call is recorded the moment it is answered**, against the use case that is running: a daemon
        // killed in a later call runs no finalizer, so a receipt held until the run ends is money spent and never
        // written down. The use case is the one the next `write` closes, and `reads` is how many that has been.
        const running = (): { useCase: string; line: number } => {
          const at = request.useCases[reads.length] ?? request.useCases[request.useCases.length - 1]
          return at === undefined ? { useCase: '', line: 0 } : { useCase: at.name, line: at.line }
        }
        const bill = (r: { costUsd: number | null; usage?: unknown; ms: number }): Effect.Effect<void> =>
          Effect.uninterruptible(
            request.spent(running(), {
              runtime: 'claude-code',
              turns: 0,
              durationMs: Math.round(r.ms),
              usage: Array.isArray(r.usage) ? (r.usage as ActionSpent['usage']) : [],
              costUsd: r.costUsd,
            }),
          )
        const write: ResultWriter = (outcome) =>
          Effect.gen(function* () {
            const { result, files } = toAllure(outcome, request.scriptPath, () => crypto.randomUUID())
            for (const f of files)
              yield* Effect.tryPromise({ try: () => writeFile(join(results, f.name), f.content), catch: (e) => e })
            const screenshots = result.steps.map((s) => {
              const shot = s.attachments?.find((a) => a.name === 'screenshot')
              return shot?.source === undefined ? null : join(realResults, shot.source)
            })
            reads.push(readOf(outcome, screenshots))
          }).pipe(Effect.orDie) as ReturnType<ResultWriter>

        // A model that is not there is the environment's failure and not the page's: the first call that decides a
        // verdict and gets no answer from the runtime stops the run, so nothing more is spent at a wall and the
        // script is not repeated for it.
        let unavailable: string | null = null
        // **A lock stops the run the same way** (the day's ceiling, a usage limit, a pause): asked before every call,
        // so a ceiling this run or another pass reaches is met at the next call and not at the end of the script.
        let lockedBy: string | null = null
        // The receipts `spent` is to drop: an ask answered here unmade, and an answer this watcher already took the
        // receipt of, because the runner may be stopped between the answer and its own `spent` call.
        let unmade = 0
        const model = parts.model({ runtime, where }, { runtime: lookRuntime, where: lookWhere }, realResults)
        const watched: Model = {
          ask: (q) =>
            Effect.gen(function* () {
              if (unavailable !== null) {
                unmade += 1
                return { answer: null, costUsd: null, failure: unavailable } satisfies ModelAnswer
              }
              const lock = request.locked === undefined ? null : yield* request.locked()
              if (lock !== null) {
                lockedBy = lock
                unavailable = `the project is locked — ${lock}`
                unmade += 1
                abort.abort()
                return { answer: null, costUsd: null, failure: unavailable } satisfies ModelAnswer
              }
              const t0 = Date.now()
              const answer = yield* model.ask(q)
              // The receipt is taken first, before anything here can stop the runner: an abort interrupts its
              // race ahead of its own `spent`, and an answer that was paid for must not be lost with it.
              yield* bill({
                costUsd: answer.costUsd,
                ...(answer.usage === undefined ? {} : { usage: answer.usage }),
                ms: Date.now() - t0,
              })
              unmade += 1
              if (abort.signal.aborted) return answer
              const why = unavailableOf(answer, q.read)
              if (why === null) return answer
              unavailable = why
              abort.abort()
              return answer
            }),
        }

        const spentOf = (r: Parameters<Spent>[0]): Effect.Effect<void> => {
          if (unmade > 0) {
            unmade -= 1
            return Effect.void
          }
          return bill(r)
        }

        // A `given:` line is run by a model proposing commands (#1698). It is asked through `watched` and billed
        // through the same `spentOf` the runner's own calls are, so the lock, the receipt and an unavailable model
        // are exactly theirs; and the loop calls `spent` once after every `ask`, which is what `unmade` counts on.
        // A host that cannot sandbox is checked before the first command and ends the run as an environment failure.
        let sandboxDown: string | null = null
        // `seeds.log` is the record of what a seed's commands did; a line that cannot be written leaves a hole in it, so
        // the run ends as an environment failure saying so and never as a case that passed on an incomplete audit.
        let seedLogLost: string | null = null
        const seedsPath = request.seeds
        // A seed port counts its own calls from 1, so each environment instance's port names its calls under a stamp
        // of its own: the call id is also a Claude session id, and two instances must not share one.
        let instances = 0
        const seedOf = (environment: RunningEnvironment): Seed | undefined => {
          if (seedsPath === undefined) return undefined
          const instanceStamp = instances === 0 ? stamp : `${stamp}-${instances}`
          instances += 1
          const vars = {
            dir: environment.dir,
            ports: Object.fromEntries(Object.entries(environment.ports).map(([name, p]) => [name, p.port])),
          }
          const seedLog = join(dir, 'seeds.log')
          const hooks = {
            signal: abort.signal,
            onSpawning: (spawning: { step: string; tmp: string }) => recordPending(groups, spawning),
            onSpawned: (step: string) => {
              try {
                forgetPending(groups, step)
              } catch {
                // A pending record left beside a recorded group is read by `reconcile` as the group's own.
              }
            },
            onGroup: (group: Parameters<NonNullable<GroupHooks['onGroup']>>[0]) => {
              try {
                recordGroup(groups, group)
              } catch (e) {
                unrecorded ??= messageOf(e)
                abort.abort()
              }
            },
            onGroupGone: (pgid: number) => {
              try {
                forgetGroup(groups, pgid)
              } catch {
                // A record left behind names a group that is gone; `reconcile` says so and removes it.
              }
            },
          } satisfies GroupHooks
          const here = parts.sandboxHere ?? sandboxHere
          let inner: SeedShell | null = null
          const down = (message: string): SeedFailed => {
            sandboxDown ??= message
            abort.abort()
            return new SeedFailed({ message: `the seed shell could not be started: ${message}` })
          }
          const shell: SeedShell = (command, options) =>
            Effect.gen(function* () {
              if (inner === null) {
                yield* here.pipe(Effect.mapError((e) => down(e.message)))
                inner = yield* (parts.seedShell ?? makeSeedShell)({
                  worktree: root,
                  runDir: environment.dir,
                  ports: environment.ports,
                  processEnv: environment.processEnv,
                  logDir: dir,
                  hooks,
                }).pipe(Effect.mapError((e) => down(e.message)))
              }
              return yield* inner(command, options)
            })
          const files = parts.seedFiles ?? diskSeedFiles
          return makeSeedPort({
            model: watched,
            spent: spentOf,
            seedModel: request.seedModel ?? DEFAULT_SEED_MODEL,
            runStamp: instanceStamp,
            signal: abort.signal,
            seeds: readSeeds(resolve(root, seedsPath)).pipe(
              Effect.provideService(SeedFiles, files),
              Effect.mapError((e) => ({ message: e.message })),
            ),
            vars,
            tcp: Object.values(environment.ports).some((p) => p.tcp),
            timeout: { ms: durationMs(request.definition.timeout), label: request.definition.timeout },
            shell,
            logPath: seedLog,
            readRunFile: (name) =>
              Effect.tryPromise({
                try: () => readFile(join(environment.dir, name), 'utf8'),
                catch: (e) => e as NodeJS.ErrnoException,
              }).pipe(
                Effect.catch((e) =>
                  e.code === 'ENOENT' ? Effect.succeed(null) : Effect.fail({ message: messageOf(e) }),
                ),
              ),
            log: (text) => {
              try {
                appendFileSync(seedLog, text)
              } catch (e) {
                seedLogLost ??= messageOf(e)
                abort.abort()
              }
            },
          })
        }
        let seed: Seed | undefined = seedOf(environment)

        // Before every case but the first: `reset` when the environment has one, else a restart — and a `reset` that
        // fails is a restart too. Only a restart that fails is the environment's failure.
        const between = (_next: number) =>
          Effect.gen(function* () {
            const reset = instance?.environment.reset ?? null
            if (reset !== null) {
              const reset_ = yield* reset.pipe(Effect.result)
              if (reset_._tag === 'Failure') {
                if (reset_.failure.interrupted) return yield* Effect.fail(reset_.failure)
                envLog.push(`reset failed (${reset_.failure.message}); restarting the environment`)
              } else {
                // The reset keeps this instance's directory: a cookie file left by the last case would sign the next in.
                const cleared = yield* Effect.tryPromise({
                  try: () => rm(join(environment.dir, 'cookies.txt'), { force: true }),
                  catch: (e) => e,
                }).pipe(Effect.result)
                if (cleared._tag === 'Success') {
                  return seed === undefined ? { base: environment.base } : { base: environment.base, seed }
                }
                envLog.push(
                  `cookies.txt could not be removed (${messageOf(cleared.failure)}); restarting the environment`,
                )
              }
            }
            // Stopped first, so that the next instance can take the old one's numbered ports again.
            const old = instance
            instance = null
            if (old !== null) yield* Scope.close(old.scope, Exit.void)
            const fresh = yield* openInstance
            instance = fresh
            environment = fresh.environment
            seed = seedOf(environment)
            return seed === undefined ? { base: environment.base } : { base: environment.base, seed }
          })

        const summary = yield* parts.runScript(request.useCases, {
          browser,
          model: watched,
          spent: spentOf,
          ...(seed === undefined ? {} : { seed }),
          stash: fsStash(realResults),
          write,
          base: environment.base,
          signal: abort.signal,
          runStamp: stamp,
          between,
        })

        const gone = died as EnvironmentFailed | null
        if (gone !== null) return environmentFailed(`the application ended under the run: ${failureSaid(gone)}`, reads)
        if (request.signal?.aborted) return interrupted(reads)
        const held = lockedBy as string | null
        if (held !== null) return locked(`the run was stopped unfinished: the project is locked — ${held}`, reads)
        const noSandbox = sandboxDown as string | null
        if (noSandbox !== null) return environmentFailed(`a given: line could not be run: ${noSandbox}`, reads)
        const lostLog = seedLogLost as string | null
        if (lostLog !== null)
          return environmentFailed(`seeds.log could not be written, so the seed audit is incomplete: ${lostLog}`, reads)
        const lostGroup = unrecorded as string | null
        if (lostGroup !== null)
          return environmentFailed(`a seed's process group could not be recorded: ${lostGroup}`, reads)
        const down = unavailable as string | null
        if (down !== null) return environmentFailed(`the model did not answer: ${down}`, reads)
        if (summary.end === 'interrupted') return interrupted(reads)
        if (summary.end === 'environment' && summary.failure !== undefined)
          return environmentFailed(failureSaid(summary.failure), reads)
        if (summary.end === 'unreachable')
          return environmentFailed(`the application was not reachable at ${environment.base}`, reads)
        return { _tag: 'Read', useCases: reads } satisfies VerifyRunAnswer
      }),
    ).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.succeed<VerifyRunAnswer>(interrupted(reads))
          : Effect.succeed(environmentFailed(`the verify machine failed: ${messageOf(Cause.squash(cause))}`, reads)),
      ),
    )
  }

export const verifyMachine: VerifyMachine = makeVerifyMachine(realParts)
