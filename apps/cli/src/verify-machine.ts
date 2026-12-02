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
import { createRuntime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import {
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

const environmentFailed = (said: string): VerifyRunAnswer => ({ _tag: 'EnvironmentFailed', said })

const failureSaid = (f: EnvironmentFailed): string => `${f.step} — ${f.message}${f.tail === '' ? '' : `\n${f.tail}`}`

export const verifyMachine: VerifyMachine = (request: VerifyMachineRequest) =>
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
      const browser = yield* launchBrowser()
      const root = request.worktree
      const envLog: string[] = []
      yield* Effect.addFinalizer(() =>
        Effect.tryPromise({
          try: () => writeFile(join(dir, 'environment.log'), `${envLog.join('\n')}\n`),
          catch: (e) => e,
        }).pipe(Effect.ignore),
      )
      const started = yield* startEnvironment(request.definition, {
        cwd: resolve(root, request.definition.workdir),
        root,
        signal: abort.signal,
        log: (line) => envLog.push(line),
        onExit: (failure) => {
          died = failure
          abort.abort()
        },
      }).pipe(Effect.result)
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
          bill({ useCase: outcome.name, line: outcome.line })
        }).pipe(Effect.orDie) as ReturnType<ResultWriter>

      const summary = yield* runScript(request.useCases, {
        browser,
        model: runtimeModel(runtime, where, runnableEnv({}), {
          runtime: lookRuntime,
          where: lookWhere,
          results: realResults,
        }),
        ...(environment.seed === null
          ? {}
          : { seed: commandSeed(quoted(environment.seed), { cwd: environment.cwd, env: environment.processEnv }) }),
        spent: (r) => Effect.sync(() => void pending.push(r)),
        stash: fsStash(realResults),
        write,
        base: environment.base,
        signal: abort.signal,
        runStamp: stamp,
      })
      // Calls made for a use case that was cut off are billed to the first one that never finished.
      const unfinished = request.useCases[reads.length]
      if (unfinished !== undefined) bill({ useCase: unfinished.name, line: unfinished.line })

      const gone = died as EnvironmentFailed | null
      if (gone !== null) return environmentFailed(`the application ended under the run: ${failureSaid(gone)}`)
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
