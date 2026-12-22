import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

/**
 * **What a check says on the commit a pass was cut at** (#743, 0108 §13) — the
 * port the guard in #744 asks before a `build` refusal buys a round.
 * `conduct.ts` builds one per store and `runAttempt` asks it through `baseIsRed`. The question
 * is built by `baseCheckQuestion` below, which needs a project and its recipe and no attempt: a
 * pass is one caller of it.
 *
 * It answers from the log when a `BaseChecked` for this commit, this
 * command and this boundary is already on `int-<project>-<base>`, and otherwise cuts a throwaway
 * worktree *detached at the sha*, runs `prepared`'s `run:` commands and then
 * the command, and appends what it said. `provisionWorktree`'s `at` is not
 * used: it refuses a sha that is not on the ticket's own branch, and a base
 * commit never is.
 *
 * - **Only a command that ran to an exit code is recorded.** A timeout, an
 *   abort, a failed cut, a failed install or a failed read is `unknown` and is
 *   never appended: a cached `red` holds every later ticket on that commit, so
 *   a flake recorded as `red` would hold them all until the base moves.
 * - **A non-zero exit is run once more, at once, in the same tree** (0108 §17, #1207); `prepared` is not.
 *   The rerun can only turn a red into a green, never produce a red: red twice records the second run's
 *   evidence, red then green records green with the first run's failing tests as `flaky`, and a second run
 *   with no exit code is `unknown`, never the first run's red.
 * - **One run per `(stream, baseSha, command, fingerprint)` in flight.** Two passes in one
 *   conductor (0102) share the promise. It runs on the *first* asker's `signal`
 *   and `runId`: if that pass is aborted the second asker also gets `unknown`,
 *   nothing is appended, and its next ask runs it again. That is deliberate.
 * - **The stream has other writers** (the merge lane, `integrate.ts`), so the
 *   append is at the version just read and retries on a lost race, bounded.
 *   A failed append is noted and the answer is still returned; `conduct.ts`'s
 *   `appendNow` is not used because it turns a failure into a defect.
 * - The key is the commit, the `run:` text exactly, and the **boundary** it ran under (0108 §13, 0127 §15). Every
 *   check runs on the host, so the boundary is `unsandboxed`; an answer an older conductor recorded under a sandbox
 *   fingerprint never answers it, and an event with no `boundary` is `unsandboxed`. The install command, env and
 *   timeout are not in it.
 */
import { type CommandOutcome, type RunCommandOptions, boundedEvidence, commandEffect } from '@lingtai/actions'
import { extensionEnv, productionPatterns, renderEnvFile, runnableEnv, type AgentEnv } from '@lingtai/agent-env'
import { failingTestsOf, integrationStream, parsePayload } from '@lingtai/domain'
import { ConcurrencyError, type EventStore } from '@lingtai/event-store'
import { parseDuration, submodulesOf, type ResolvedRecipe } from '@lingtai/recipe'
import { mirrorPathFor, mirrorWrite, worktreePath, type TokenSource } from '@lingtai/repo'
import { Effect, Fiber, Result } from 'effect'

import { Repo } from './ports.ts'

export interface BaseCheckQuestion {
  project: string
  /** The branch, e.g. `main`. */
  base: string
  /** The full sha `rev-parse` gave. */
  baseSha: string
  /** The `run:` text to check. */
  command: string
  /** The `run:` actions of `prepared`, in order, each with its own env and timeout. */
  prepared: readonly BaseCheckCommand[]
  /** The environment the commands get — already resolved by the caller. */
  env: Record<string, string>
  runId: string
  signal: AbortSignal
  timeoutMs: number
  /**
   * The git and filesystem work of one cut. Per ask and not per instance: the instance is shared
   * by every pass in a conductor (#744), and the clone to cut from and the env file to plant are
   * the asking pass's own.
   */
  tree: BaseCheckTree
}

/** The boundary of a command that ran with no sandbox, and what an event with no `boundary` reads as. */
export const UNSANDBOXED = 'unsandboxed'

export interface BaseCheckCommand {
  run: string
  env: Record<string, string>
  timeoutMs: number
}

export interface BaseCheckTree {
  /** `git worktree add --force --detach <path> <sha>`. */
  cut: (path: string, sha: string) => Promise<void>
  remove: (path: string) => Promise<void>
  /** Plants the env file in the cut. */
  plant: (path: string) => Promise<void>
}

export type BaseCheckAnswer =
  | { verdict: 'green'; exitCode: 0; boundary: string; from: 'log' | 'ran' }
  | { verdict: 'red'; exitCode: number; evidence: string; boundary: string; from: 'log' | 'ran' }
  | { verdict: 'unknown'; why: string }

export interface BaseCheckDeps {
  store: Pick<EventStore, 'read' | 'append'>
  run: (options: RunCommandOptions) => Effect.Effect<CommandOutcome, unknown>
  worktreePath: (project: string, sha7: string, runId: string) => string
  /** The run-log line for a failed append or removal. */
  note: (line: string) => void
}

const ATTEMPTS = 8

/** A port's promise as an Effect whose failure is whatever it rejected with. */
const attempt = <A>(call: () => Promise<A>): Effect.Effect<A, unknown> =>
  Effect.tryPromise({ try: () => call(), catch: (error) => error })

const answered = (answer: BaseCheckAnswer): BaseCheckAnswer => answer

const unknownWith = (why: string): BaseCheckAnswer => ({ verdict: 'unknown', why })

export function createBaseCheck(deps: BaseCheckDeps): {
  ask: (q: BaseCheckQuestion) => Effect.Effect<BaseCheckAnswer>
} {
  // Fibers, not Effects: two passes asking one question join one run (#744). They are
  // detached, so the run goes on to the end whoever stops waiting for it — a pass
  // interrupted mid-check must not take the answer, or the cut worktree's removal, with it.
  const inFlight = new Map<string, Fiber.Fiber<BaseCheckAnswer>>()

  /** The log's answer for this commit, command and boundary; `undefined` is a miss. */
  function lookup(
    q: BaseCheckQuestion,
    stream: string,
    boundary: string,
  ): Effect.Effect<BaseCheckAnswer | undefined, unknown> {
    return Effect.gen(function* () {
      const read = yield* Effect.result(attempt(() => deps.store.read(stream)))
      if (Result.isFailure(read)) {
        return unknownWith(`the log could not be read: ${(read.failure as Error).message}`)
      }
      for (const event of [...read.success].reverse()) {
        if (event.type !== 'BaseChecked') continue
        const data = event.data as {
          baseSha?: string
          command?: string
          boundary?: string
          ok?: boolean
          exitCode?: number
          evidence?: string
        }
        if (data.baseSha !== q.baseSha || data.command !== q.command) continue
        if ((data.boundary ?? UNSANDBOXED) !== boundary) continue
        return data.ok
          ? answered({ verdict: 'green', exitCode: 0, boundary, from: 'log' })
          : answered({
              verdict: 'red',
              exitCode: data.exitCode ?? 1,
              evidence: data.evidence ?? '',
              boundary,
              from: 'log',
            })
      }
      return undefined
    })
  }

  function check(q: BaseCheckQuestion, stream: string, path: string): Effect.Effect<BaseCheckAnswer, unknown> {
    return Effect.gen(function* () {
      // Every check runs on the host, so the boundary is known before anything is cut and a hit costs nothing.
      const hit = yield* lookup(q, stream, UNSANDBOXED)
      if (hit !== undefined) return hit

      const ran = yield* Effect.gen(function* () {
        const cut = yield* Effect.result(attempt(() => q.tree.cut(path, q.baseSha)))
        if (Result.isFailure(cut)) {
          return {
            answer: unknownWith(`the worktree could not be cut at ${q.baseSha}: ${(cut.failure as Error).message}`),
          } as const
        }
        const commands: BaseCheckCommand[] = [...q.prepared, { run: q.command, env: q.env, timeoutMs: q.timeoutMs }]
        const boundary = UNSANDBOXED
        const planted = yield* Effect.result(attempt(() => q.tree.plant(path)))
        if (Result.isFailure(planted)) {
          return {
            answer: unknownWith(`the env file could not be planted: ${(planted.failure as Error).message}`),
          } as const
        }
        // An abort that landed while the cut or the plant was pending: `runCommand` only hears
        // aborts that come after it starts, so nothing may be started with the signal already down.
        if (q.signal.aborted) return { answer: unknownWith('the check was aborted') } as const
        const runIn = (c: BaseCheckCommand): Effect.Effect<CommandOutcome, unknown> =>
          deps.run({ run: c.run, timeoutMs: c.timeoutMs, cwd: path, env: c.env, signal: q.signal, ownGroup: true })
        for (const prep of q.prepared) {
          const prepared = yield* runIn(prep)
          if (q.signal.aborted) return { answer: unknownWith('the check was aborted') } as const
          if (prepared.timedOut || prepared.exitCode !== 0) {
            return { answer: unknownWith(`\`${prep.run}\` did not succeed: ${prepared.evidence}`) } as const
          }
        }
        const last = commands[commands.length - 1] as BaseCheckCommand
        let outcome = yield* runIn(last)
        let first: CommandOutcome | undefined
        // 0108 §17: a non-zero exit is run once more, at once, in this tree. `prepared` is not run again.
        if (!q.signal.aborted && !outcome.timedOut && outcome.exitCode !== null && outcome.exitCode !== 0) {
          first = outcome
          outcome = yield* runIn(last)
        }
        return { outcome, first, boundary } as const
      }).pipe(
        Effect.ensuring(
          attempt(() => q.tree.remove(path)).pipe(
            Effect.catch((err) =>
              Effect.sync(() => {
                deps.note(
                  `base check: could not remove ${path}: ${(err as Error).message} — it may hold the planted env file`,
                )
              }),
            ),
          ),
        ),
      )
      if (ran.outcome === undefined) return ran.answer
      const outcome = ran.outcome
      const first = ran.first

      if (q.signal.aborted) return unknownWith('the check was aborted')
      if (outcome.timedOut || outcome.exitCode === null) {
        return unknownWith(`\`${q.command}\` did not run to an exit code: ${outcome.evidence}`)
      }
      const ok = outcome.exitCode === 0
      const evidence = ok ? '' : boundedEvidence(outcome.evidence)
      const names = first !== undefined && ok ? failingTestsOf(first.evidence) : null
      if (first !== undefined && ok) {
        deps.note(`base check: \`${q.command}\` failed once on ${q.baseSha.slice(0, 7)} and passed on the rerun`)
      }
      const data = {
        base: q.base,
        baseSha: q.baseSha,
        command: q.command,
        boundary: ran.boundary,
        ok,
        exitCode: outcome.exitCode,
        durationMs: Math.max(0, Math.round(outcome.durationMs + (first?.durationMs ?? 0))),
        evidence,
        ...(names === null ? {} : { flaky: names }),
        runId: q.runId,
      }
      const recorded = yield* Effect.result(record(stream, data).pipe(Effect.catchDefect((d) => Effect.fail(d))))
      if (Result.isFailure(recorded)) {
        deps.note(`base check: could not record BaseChecked on ${stream}: ${(recorded.failure as Error).message}`)
      }
      return ok
        ? answered({ verdict: 'green', exitCode: 0, boundary: ran.boundary, from: 'ran' })
        : answered({ verdict: 'red', exitCode: outcome.exitCode, evidence, boundary: ran.boundary, from: 'ran' })
    })
  }

  function record(stream: string, data: unknown): Effect.Effect<void, unknown> {
    return Effect.gen(function* () {
      for (let attemptNo = 0; attemptNo < ATTEMPTS; attemptNo++) {
        const at = (yield* attempt(() => deps.store.read(stream))).length
        const appended = yield* Effect.result(
          attempt(() =>
            deps.store.append(stream, at, [
              { type: 'BaseChecked', actor: 'conductor', data: parsePayload('BaseChecked', data) },
            ]),
          ),
        )
        if (Result.isSuccess(appended)) return
        if (!(appended.failure instanceof ConcurrencyError)) return yield* Effect.fail(appended.failure)
        yield* Effect.sleep(20 * (attemptNo + 1))
      }
      return yield* Effect.fail(new Error(`could not record BaseChecked on ${stream} after ${ATTEMPTS} attempts`))
    })
  }

  return {
    ask(q) {
      return Effect.suspend(() => {
        const stream = integrationStream(q.project, q.base)
        const path = deps.worktreePath(q.project, q.baseSha.slice(0, 7), q.runId)
        const key = JSON.stringify([stream, q.baseSha, q.command])
        const shared = inFlight.get(key)
        if (shared) return Fiber.join(shared)
        const running = check(q, stream, path).pipe(
          // A throw anywhere in the run is an answer of *unknown*, never a failed ask.
          Effect.catchDefect((defect) => Effect.fail(defect)),
          Effect.catch((err) => Effect.succeed(unknownWith((err as Error).message))),
          Effect.ensuring(Effect.sync(() => inFlight.delete(key))),
        )
        return Effect.forkDetach(running).pipe(
          Effect.tap((fiber) => Effect.sync(() => inFlight.set(key, fiber))),
          Effect.flatMap(Fiber.join),
        )
      })
    },
  }
}

export interface BaseCheckQuestionInput {
  project: string
  base: string
  baseSha: string
  recipe: ResolvedRecipe['recipe']
  /** The name of the `build` action whose `run:` is checked. */
  action: string
  /** What `host.resolveEnv` gave: `merged` feeds each command's env, `values` is planted. */
  env: AgentEnv
  home: string
  /** Names the cut worktree and is written as `BaseChecked.runId`. A pass passes its own `runId`. */
  checkId: string
  signal: AbortSignal
  token: TokenSource | undefined
  gitEnv: NodeJS.ProcessEnv | undefined
}

export type BuiltBaseCheckQuestion = { question: BaseCheckQuestion } | { notBuilt: string }

/**
 * **The base check's question, built from a project and its recipe and no attempt** (#1206, 0122 §2).
 * A pass and a look both ask through this, so a question is built one way. It never throws: a read that
 * fails is `notBuilt`. The commands run on the host, whatever the pass's sandbox decision is (0127 §15), so
 * the question never reads one.
 *
 * The git runs against the mirror, not a pass's worktree, so there is no attempt in scope.
 */
export const baseCheckQuestion = (input: BaseCheckQuestionInput): Effect.Effect<BuiltBaseCheckQuestion, never, Repo> =>
  Effect.gen(function* () {
    const { recipe, project, home } = input
    const action = recipe.steps.build.find((a) => a.name === input.action)
    if (action === undefined || !('run' in action)) return { notBuilt: 'not a run: action in the recipe' }

    const built = Result.try({
      try: () => {
        const envFor = (declared: readonly string[]): Record<string, string> =>
          runnableEnv(extensionEnv(input.env.merged, declared, productionPatterns(recipe.env.refuseHosts)).values)
        return {
          prepared: recipe.steps.prepared.flatMap((a) =>
            'run' in a ? [{ run: a.run, env: envFor(a.env), timeoutMs: parseDuration(a.timeout) }] : [],
          ),
          env: envFor(action.env),
          timeoutMs: parseDuration(action.timeout),
        }
      },
      catch: (error) => (error as Error).message,
    })
    if (Result.isFailure(built)) return { notBuilt: built.failure }

    // Read before any mirror write, so a permit holder is never carried into the detached runs.
    const repo = yield* Repo
    const services = yield* Effect.context()
    const detached = Effect.runPromiseWith(services)
    const mirror = mirrorPathFor(project, home)
    const git = (args: string[], cwd: string) => repo.git(args, { token: input.token, env: input.gitEnv, cwd })

    const question: BaseCheckQuestion = {
      project,
      base: input.base,
      baseSha: input.baseSha,
      command: action.run,
      prepared: built.success.prepared,
      env: built.success.env,
      runId: input.checkId,
      signal: input.signal,
      timeoutMs: built.success.timeoutMs,
      tree: {
        cut: (path, sha) =>
          detached(
            Effect.gen(function* () {
              const cut = yield* Effect.result(
                mirrorWrite(mirror, git(['worktree', 'add', '--force', '--detach', path, sha], mirror)),
              )
              if (Result.isFailure(cut)) return yield* Effect.die(new Error(cut.failure.detail))
              if (submodulesOf(recipe)) {
                // `worktree add` leaves submodule directories empty, as `provisionWorktree` says.
                yield* repo.git(['submodule', 'update', '--init', '--recursive'], {
                  token: input.token,
                  env: input.gitEnv,
                  cwd: path,
                })
              }
            }),
          ),
        remove: (path) =>
          detached(
            Effect.gen(function* () {
              const gone = yield* Effect.result(
                mirrorWrite(mirror, git(['worktree', 'remove', '--force', path], mirror)),
              )
              if (Result.isFailure(gone)) return yield* Effect.die(new Error(gone.failure.detail))
            }),
          ),
        plant: (path) => {
          const plantedAt = resolve(path, recipe.env.plantAt)
          return mkdir(dirname(plantedAt), { recursive: true }).then(() =>
            writeFile(plantedAt, renderEnvFile(input.env.values), { mode: 0o600 }),
          )
        },
      },
    }
    return { question }
  })

const baseChecks = new WeakMap<EventStore, ReturnType<typeof createBaseCheck>>()

/**
 * **The one base check of a store in this process**: its in-flight map is what makes two asks about one commit one run
 * (#744, 0122), so a pass and a PR's build share it.
 */
export function baseCheckFor(store: EventStore, log: (line: string) => void, home: string) {
  let check = baseChecks.get(store)
  if (check === undefined) {
    check = createBaseCheck({
      store,
      run: commandEffect,
      worktreePath: (project, sha7, runId) => worktreePath(home, project, `base-${sha7}-${runId}`),
      note: log,
    })
    baseChecks.set(store, check)
  }
  return check
}
