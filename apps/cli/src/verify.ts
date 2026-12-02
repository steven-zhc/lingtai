/**
 * `lingtai verify run <script> --base <url>` (ADR 0132): the claude-code runtime as the model port, the
 * `--seed` command as the seed port, Ctrl+C, and what is printed. The runner is `@lingtai/verify`'s.
 *
 * Imported lazily by the command, and `playwright` lazily inside the adapter.
 */
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'

import { createRuntime, type RunOutcome, type Runtime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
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
import { launchBrowser } from '@lingtai/verify/playwright'
import { Cause, Effect } from 'effect'

import { chatDir, prepare, readerSettings } from './discuss.ts'

export interface VerifyOptions {
  script: string
  base: string
  /** A shell command run as `<command> <name> '<json>'` for each `given:`. */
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
 * The `--seed` port: `sh -c '<command> "$@"' sh <name> <json>`. The JSON is an argument and never part of the
 * shell text, so a `'` in it is data. stdio is inherited, as 022 did.
 */
export const commandSeed =
  (command: string): Seed =>
  (name, args) =>
    Effect.callback<void, SeedFailed>((resume) => {
      const child = spawn('sh', ['-c', `${command} "$@"`, 'sh', name, JSON.stringify(args)], { stdio: 'inherit' })
      child.once('error', (e) =>
        resume(Effect.fail(new SeedFailed({ message: `seed ${name} did not start: ${e.message}` }))),
      )
      child.once('close', (code) =>
        resume(
          code === 0
            ? Effect.void
            : Effect.fail(new SeedFailed({ message: `seed ${name} exited ${code === null ? 'on a signal' : code}` })),
        ),
      )
      return Effect.sync(() => {
        child.kill()
      })
    })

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

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  if (s.length === 0) return 0
  return s.length % 2 === 1 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2
}

export function verifyRun(options: VerifyOptions, world: VerifyWorld = liveWorld): Effect.Effect<number, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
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

      const browser = yield* launchBrowser().pipe(Effect.result)
      if (browser._tag === 'Failure') {
        world.err(browser.failure.message)
        return 2
      }

      // Ctrl+C: `entry.ts` does not interrupt the fiber, so a listener of our own aborts the run, which
      // closes its use case, its context (saving the trace) and the browser through this scope.
      const abort = new AbortController()
      const onSignal = (): void => abort.abort()
      yield* Effect.acquireRelease(
        Effect.sync(() => process.on('SIGINT', onSignal)),
        () => Effect.sync(() => process.off('SIGINT', onSignal)),
      )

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
        ...(options.seed === null ? {} : { seed: commandSeed(options.seed) }),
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
        base: options.base,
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
      if (summary.end === 'unreachable') world.err(`base not reachable: ${options.base}`)
      world.log(`results: ${path}`)
      world.log(`npx allure serve ${path}`)
      return exitCodeOf(summary)
    }),
  )
}
