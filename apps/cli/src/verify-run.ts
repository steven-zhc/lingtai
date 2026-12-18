/**
 * `lingtai verify run --env` in a worktree of its own (#1829): cut from the project's base the way `seed run` cuts its own,
 * made ready with the recipe's `steps.prepared`, the environment started there, the worktree removed when the command ends.
 * Without it the environment starts in the checkout the command is typed in, and a checkout whose board is already running
 * refuses a second `next dev`.
 *
 * `--here` runs in the current checkout, as before. The cases file is read from the base as pushed, at the same
 * repository-relative path; the translation beside it is written back to the checkout, which outlives the worktree.
 */
import { execFileSync } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

import { stepsPathOf } from '@lingtai/verify'
import { Effect, type Scope } from 'effect'

import { callerDirectory } from './pr.ts'
import {
  cutWorktree,
  removeWorktree,
  VERIFY_RUN,
  VERIFY_RUN_KEPT,
  type SeedBranchParts,
  type SeedSession,
} from './seed-branch.ts'
import {
  environmentFromRecipe,
  type EnvironmentPort,
  liveWorld,
  verifyRun,
  type VerifyOptions,
  type VerifyWorld,
} from './verify.ts'

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** What is reached outside the command, so that a test runs no git and touches no file. */
export interface VerifyRunParts {
  /** `git rev-parse --show-toplevel` of the current directory. */
  checkoutRoot: Effect.Effect<string, Error>
  /** Whether a file is there. */
  exists: (path: string) => Effect.Effect<boolean>
  /** The environment port for a worktree root; absent, the machine's recipe is read there. */
  environment?: (options: VerifyOptions, root: string) => Effect.Effect<EnvironmentPort | string>
  cwd: () => string
  /** A signal of the caller's own, in place of Ctrl+C: a test aborts it. */
  abort?: AbortController
}

export const realVerifyRunParts: VerifyRunParts = {
  checkoutRoot: Effect.try({
    try: () =>
      execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: callerDirectory(), encoding: 'utf8' }).trim(),
    catch: (e) => new Error(`not inside a git checkout: ${messageOf(e)}`),
  }),
  exists: (path) =>
    Effect.tryPromise({ try: () => stat(path), catch: (e) => e }).pipe(
      Effect.as(true),
      Effect.catch(() => Effect.succeed(false)),
    ),
  environment: environmentFromRecipe,
  cwd: () => callerDirectory(),
}

export function verifyRunInWorktree(
  options: VerifyOptions,
  world: VerifyWorld = liveWorld,
  branch: SeedBranchParts,
  parts: VerifyRunParts = realVerifyRunParts,
  /** An environment port of the caller's own, in place of the recipe's: a test gives a fake. */
  environment?: EnvironmentPort,
): Effect.Effect<number, unknown> {
  // `--base` starts no environment, and a refusal of the flags is `verifyRun`'s, before anything is cut.
  if (options.here === true || options.env === null || options.base !== null || options.seed !== null) {
    if (options.here === true && options.env !== null && options.base === null) {
      world.log('checkout: the current directory (--here)')
    }
    return verifyRun(options, world, environment)
  }
  return Effect.scoped(
    Effect.gen(function* () {
      // Ctrl+C from here on, before anything is cut: a worktree made while Node still takes its default is one nothing removes.
      const local = parts.abort ?? new AbortController()
      if (parts.abort === undefined) {
        const onSignal = (): void => local.abort()
        const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            for (const sig of signals) process.on(sig, onSignal)
          }),
          () =>
            Effect.sync(() => {
              for (const sig of signals) process.off(sig, onSignal)
            }),
        )
      }
      const interrupted = Effect.callback<'interrupted'>((resume) => {
        if (local.signal.aborted) {
          resume(Effect.succeed('interrupted'))
          return
        }
        const onAbort = (): void => resume(Effect.succeed('interrupted'))
        local.signal.addEventListener('abort', onAbort, { once: true })
        return Effect.sync(() => local.signal.removeEventListener('abort', onAbort))
      })

      // Set when the environment's start actually runs, not when its Effect is built.
      let environmentReached = false
      const removeOnExit =
        (session: SeedSession) =>
        (path: string): Effect.Effect<void, never, Scope.Scope> =>
          Effect.addFinalizer(() =>
            options.keep && environmentReached
              ? Effect.sync(() => world.log(`kept worktree: ${path} — remove it with git worktree remove ${path}`))
              : removeWorktree(session, path).pipe(
                  Effect.catch((e) =>
                    Effect.sync(() => world.err(`✗ the worktree ${path} could not be removed: ${messageOf(e)}`)),
                  ),
                ),
          )

      const setup = Effect.gen(function* () {
        const opened = yield* branch.open(options.project).pipe(Effect.result)
        if (opened._tag === 'Failure') {
          world.err(`cannot read the recipe: ${messageOf(opened.failure)}`)
          return { code: 2 }
        }
        if (typeof opened.success === 'string') {
          world.err(opened.success)
          return { code: 2 }
        }
        const session: SeedSession = opened.success
        // The cases path is taken relative to the repository root, before anything is cut: a path outside costs nothing.
        const top = yield* parts.checkoutRoot.pipe(Effect.result)
        if (top._tag === 'Failure') {
          world.err(`cannot find the repository: ${messageOf(top.failure)}`)
          return { code: 2 }
        }
        const rel = relative(top.success, resolve(parts.cwd(), options.cases))
        if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
          world.err(`${options.cases} is not inside the repository ${top.success}`)
          return { code: 2 }
        }
        const made = yield* cutWorktree(
          session,
          world,
          options.keep ? VERIFY_RUN_KEPT : VERIFY_RUN,
          removeOnExit(session),
        ).pipe(Effect.result)
        if (made._tag === 'Failure') {
          world.err(`✗ the worktree could not be made: ${messageOf(made.failure)}`)
          yield* session.git(['worktree', 'prune'], { write: true }).pipe(Effect.ignore)
          return { code: 2 }
        }
        const path = made.success.path
        const inTree = join(path, rel)
        if (!(yield* parts.exists(inTree))) {
          world.err(
            `${options.cases} is not on ${session.facts.target} as pushed (${rel}) — commit and push it, or use --here to run the checkout as it stands`,
          )
          return { code: 2 }
        }
        return { session, path, cut: made.success.cut, inTree }
      })
      const ready = yield* Effect.raceFirst(setup, interrupted)
      if (ready === 'interrupted') {
        world.log('interrupted')
        return 130
      }
      if (ready.session === undefined || ready.path === undefined || ready.cut === undefined) return ready.code ?? 2
      const { session, path, cut, inTree } = ready
      const abort = local
      world.log(`worktree: ${path}`)
      world.log(`cut from ${session.facts.target} at ${cut.slice(0, 12)}`)

      const found = environment ?? (yield* (parts.environment ?? environmentFromRecipe)(options, path))
      if (typeof found === 'string') {
        world.err(found)
        return 2
      }
      // Made ready once per command, before the first start: a restart between cases does not install again.
      let prepared = session.prepare === undefined
      const port: EnvironmentPort = (run) =>
        Effect.suspend(() => {
          environmentReached = true
          if (prepared || session.prepare === undefined) return found(run)
          return session.prepare(path, run.signal, run.log).pipe(
            Effect.tap(() => Effect.sync(() => void (prepared = true))),
            Effect.flatMap(() => found(run)),
          )
        })
      return yield* verifyRun(options, world, port, {
        casesPath: inTree,
        stepsFallback: stepsPathOf(inTree),
        abort,
      })
    }),
  )
}
