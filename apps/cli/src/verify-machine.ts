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
import { mkdir, realpath, rm, writeFile } from 'node:fs/promises'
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
import {
  type Model,
  type ModelAnswer,
  type ResultWriter,
  type UseCaseOutcome,
  fsStash,
  prepareResultsDir,
  runScript,
  toAllure,
} from '@lingtai/verify'
import { type EnvironmentFailed, startEnvironment } from '@lingtai/verify/environment'
import { launchBrowser } from '@lingtai/verify/playwright'
import { Cause, Effect } from 'effect'

import { chatDir, prepare, readerSettings } from './discuss.ts'
import { commandSeed, runtimeModel } from './verify.ts'

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const asError = (e: unknown): Error => new Error(messageOf(e))
const quoted = (path: string): string => `'${path.replaceAll("'", `'\\''`)}'`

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

const environmentFailed = (said: string): VerifyRunAnswer => ({ _tag: 'EnvironmentFailed', said })

const failureSaid = (f: EnvironmentFailed): string => `${f.step} — ${f.message}${f.tail === '' ? '' : `\n${f.tail}`}`

/** What the machine reaches for outside itself, so that a test hands in a script run that needs no browser or model. */
export interface MachineParts {
  readonly launchBrowser: typeof launchBrowser
  readonly startEnvironment: typeof startEnvironment
  readonly runScript: typeof runScript
  /** The model port over the runtime that answers `do:` and `check:`, and the one that may read `results`. */
  readonly model: (
    ask: { runtime: Runtime; where: Where },
    look: { runtime: Runtime; where: Where },
    results: string,
  ) => Model
}

type Where = { cwd: string; settingsPath: string }

const realParts: MachineParts = {
  launchBrowser,
  startEnvironment,
  runScript,
  model: (ask, look, results) => runtimeModel(ask.runtime, ask.where, runnableEnv({}), { ...look, results }),
}

export const makeVerifyMachine =
  (parts: MachineParts): VerifyMachine =>
  (request: VerifyMachineRequest) =>
    Effect.scoped(
      Effect.gen(function* () {
        const dir = yield* claimDir(request.runDir, request.round)
        const results = yield* prepareResultsDir(dir)
        const abort = new AbortController()
        const onAbort = (): void => abort.abort()
        request.signal?.addEventListener('abort', onAbort, { once: true })
        yield* Effect.addFinalizer(() => Effect.sync(() => request.signal?.removeEventListener('abort', onAbort)))
        if (request.signal?.aborted) abort.abort()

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
        const started = yield* parts
          .startEnvironment(request.definition, {
            cwd: resolve(root, request.definition.workdir),
            root,
            signal: abort.signal,
            log: (line) => envLog.push(line),
            onExit: (failure) => {
              died = failure
              abort.abort()
            },
            onSpawning: (spawning) => recordPending(groups, spawning),
            onSpawned: (step) => {
              try {
                forgetPending(groups, step)
              } catch {
                // A pending record left beside a recorded group is read by `reconcile` as the group's own.
              }
            },
            onGroup: (group) => {
              try {
                recordGroup(groups, group)
              } catch (e) {
                unrecorded ??= messageOf(e)
                abort.abort()
              }
            },
            onGroupGone: (pgid) => {
              try {
                forgetGroup(groups, pgid)
              } catch {
                // A record left behind names a group that is gone; `reconcile` says so and removes it.
              }
            },
          })
          .pipe(Effect.result)
        if (unrecorded !== null)
          return environmentFailed(`the environment's process group could not be recorded: ${unrecorded}`)
        if (started._tag === 'Failure') {
          return started.failure.interrupted
            ? ({ _tag: 'Interrupted' } satisfies VerifyRunAnswer)
            : environmentFailed(failureSaid(started.failure))
        }
        const environment = started.success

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

        // A model call is billed against the use case it was made for, which is the one the next `write` closes.
        const pending: Array<{ costUsd: number | null; usage?: unknown; ms: number; model: string }> = []
        const reads: VerifyUseCaseRead[] = []
        const bill = (at: { useCase: string; line: number }): void => {
          for (const r of pending.splice(0)) {
            const spent: ActionSpent = {
              runtime: 'claude-code',
              turns: 0,
              durationMs: Math.round(r.ms),
              usage: Array.isArray(r.usage) ? (r.usage as ActionSpent['usage']) : [],
              costUsd: r.costUsd,
            }
            request.spent(at, spent)
          }
        }
        // **Every receipt is billed, whichever way this scope ends**: a write that fails, a defect, an interruption.
        // The model was paid for and the receipt is the only record of it. What is still pending when the scope
        // closes was made for the use case that never finished, or for the last one when none is left.
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            const at = request.useCases[reads.length] ?? request.useCases[request.useCases.length - 1]
            if (at !== undefined) bill({ useCase: at.name, line: at.line })
          }),
        )
        const write: ResultWriter = (outcome) =>
          Effect.gen(function* () {
            // First: the calls were made and paid for before the outcome could be written, and a write that fails
            // (a full disk) must not take their receipts with it.
            bill({ useCase: outcome.name, line: outcome.line })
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
        // The receipts `spent` is to drop: an ask answered here unmade, and an answer this watcher already took the
        // receipt of, because the runner may be stopped between the answer and its own `spent` call.
        let unmade = 0
        const model = parts.model({ runtime, where }, { runtime: lookRuntime, where: lookWhere }, realResults)
        const watched: Model = {
          ask: (q) => {
            if (unavailable !== null) {
              unmade += 1
              return Effect.succeed<ModelAnswer>({ answer: null, costUsd: null, failure: unavailable })
            }
            const t0 = Date.now()
            return model.ask(q).pipe(
              Effect.tap((answer) =>
                Effect.sync(() => {
                  // The receipt is taken first, before anything here can stop the runner: an abort interrupts its
                  // race ahead of its own `spent`, and an answer that was paid for must not be lost with it.
                  pending.push({
                    costUsd: answer.costUsd,
                    ...(answer.usage === undefined ? {} : { usage: answer.usage }),
                    ms: Date.now() - t0,
                    model: q.model,
                  })
                  unmade += 1
                  if (abort.signal.aborted) return
                  const why = unavailableOf(answer, q.read)
                  if (why === null) return
                  unavailable = why
                  abort.abort()
                }),
              ),
            )
          },
        }

        const summary = yield* parts.runScript(request.useCases, {
          browser,
          model: watched,
          ...(environment.seed === null
            ? {}
            : { seed: commandSeed(quoted(environment.seed), { cwd: environment.cwd, env: environment.processEnv }) }),
          spent: (r) =>
            Effect.sync(() => {
              if (unmade > 0) unmade -= 1
              else pending.push(r)
            }),
          stash: fsStash(realResults),
          write,
          base: environment.base,
          signal: abort.signal,
          runStamp: stamp,
        })

        const gone = died as EnvironmentFailed | null
        if (gone !== null) return environmentFailed(`the application ended under the run: ${failureSaid(gone)}`)
        if (request.signal?.aborted) return { _tag: 'Interrupted' } satisfies VerifyRunAnswer
        const down = unavailable as string | null
        if (down !== null) return environmentFailed(`the model did not answer: ${down}`)
        if (summary.end === 'interrupted') return { _tag: 'Interrupted' } satisfies VerifyRunAnswer
        if (summary.end === 'unreachable')
          return environmentFailed(`the application was not reachable at ${environment.base}`)
        return { _tag: 'Read', useCases: reads } satisfies VerifyRunAnswer
      }),
    ).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.succeed<VerifyRunAnswer>({ _tag: 'Interrupted' })
          : Effect.succeed(environmentFailed(`the verify machine failed: ${messageOf(Cause.squash(cause))}`)),
      ),
    )

export const verifyMachine: VerifyMachine = makeVerifyMachine(realParts)
