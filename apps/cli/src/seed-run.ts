/**
 * `lingtai seed run` in a worktree of its own (#1808): cut from the project's base the way `seed write` cuts its own, the
 * environment started there, the worktree removed when the command ends. Without it the environment starts in the checkout
 * the command is typed in, and a checkout whose board is already running refuses a second `next dev`.
 *
 * `--here` runs in the current checkout, as before. The seeds are read from the base as pushed, not from the checkout.
 */
import { Effect, type Scope } from 'effect'

import { jsonErrorDocument } from './output.ts'
import { cutWorktree, removeWorktree, RUN_KEPT, type SeedBranchParts, type SeedSession } from './seed-branch.ts'
import {
  liveWorld,
  realSeedParts,
  seedListing,
  seedShow,
  verifySeed,
  type SeedParts,
  type SeedWorld,
  type VerifySeedOptions,
} from './verify-seed.ts'
import { recipeOf } from './verify.ts'

const RUN = 'seed-run.'

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function seedRun(
  options: VerifySeedOptions,
  world: SeedWorld = liveWorld,
  branch: SeedBranchParts,
  seedParts: SeedParts = realSeedParts,
  recipeAt: (project: string | null, root: string) => ReturnType<SeedParts['recipe']> = recipeOf,
): Effect.Effect<number, unknown> {
  if (options.here === true) {
    // Named from the root verifySeed itself reads (`options.root ?? facts.root`), never from the process's directory.
    const named: SeedParts = {
      ...seedParts,
      recipe: (...args) =>
        Effect.tap(seedParts.recipe(...args), (facts) =>
          typeof facts === 'string'
            ? Effect.void
            : Effect.sync(() => world.log(`checkout: ${options.root ?? facts.root} (--here)`)),
        ),
    }
    return verifySeed(options, world, named)
  }
  return Effect.scoped(
    Effect.gen(function* () {
      // Ctrl+C from here on, before anything is cut: a worktree made while Node still takes its default is one nothing removes.
      const local = seedParts.abort ?? new AbortController()
      if (seedParts.abort === undefined) {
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
      // Registered right after the claim and before the worktree exists, so whatever interrupts the cut still removes it.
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
        const made = yield* cutWorktree(session, world, options.keep ? RUN_KEPT : RUN, removeOnExit(session)).pipe(
          Effect.result,
        )
        if (made._tag === 'Failure') {
          world.err(`✗ the seed worktree could not be made: ${messageOf(made.failure)}`)
          yield* session.git(['worktree', 'prune'], { write: true }).pipe(Effect.ignore)
          return { code: 2 }
        }
        return { session, path: made.success.path, cut: made.success.cut }
      })
      const ready = yield* Effect.raceFirst(setup, interrupted)
      if (ready === 'interrupted') {
        world.log('interrupted')
        return 130
      }
      if (ready.session === undefined || ready.path === undefined || ready.cut === undefined) return ready.code ?? 2
      const { session, path, cut } = ready
      const abort = seedParts.abort ?? session.abort ?? local
      if (abort !== local) local.signal.addEventListener('abort', () => abort.abort(), { once: true })
      world.log(`worktree: ${path}`)
      world.log(`cut from ${session.facts.target} at ${cut.slice(0, 12)}`)
      return yield* verifySeed({ ...options, root: path }, world, {
        ...seedParts,
        recipe: (p) => recipeAt(p, path),
        startEnvironment: (...args) =>
          Effect.suspend(() => {
            environmentReached = true
            return seedParts.startEnvironment(...args)
          }),
        ...(session.prepare === undefined ? {} : { prepare: session.prepare }),
        abort,
      })
    }),
  )
}

/**
 * `seed list` and `seed show` read the seeds the way `seed run` does (#1818): from a worktree cut from the project's base as
 * pushed, removed when the command ends. Nothing is started, so it is not made ready. Under `--json` stdout is the one
 * document: the cut's own lines are dropped, and a cut that fails is the `error` document with code `seeds-unreadable`.
 */
const inSeedWorktree = (
  command: 'seed list' | 'seed show',
  options: { project: string | null; json?: boolean },
  world: SeedWorld,
  branch: SeedBranchParts,
  read: (path: string) => Effect.Effect<number, unknown>,
): Effect.Effect<number, unknown> => {
  const json = options.json === true
  const cutWorld: SeedWorld = json ? { log: () => {}, err: () => {} } : world
  const refused = (message: string): number => {
    if (json) world.log(jsonErrorDocument(command, 'seeds-unreadable', message))
    else world.err(message)
    return 2
  }
  return Effect.scoped(
    Effect.gen(function* () {
      const opened = yield* branch.open(options.project).pipe(Effect.result)
      if (opened._tag === 'Failure') return refused(`cannot read the recipe: ${messageOf(opened.failure)}`)
      if (typeof opened.success === 'string') return refused(opened.success)
      const session: SeedSession = opened.success
      const made = yield* cutWorktree(session, cutWorld, RUN, (path) =>
        Effect.addFinalizer(() =>
          removeWorktree(session, path).pipe(
            Effect.catch((e) =>
              Effect.sync(() => cutWorld.err(`✗ the worktree ${path} could not be removed: ${messageOf(e)}`)),
            ),
          ),
        ),
      ).pipe(Effect.result)
      if (made._tag === 'Failure') {
        yield* session.git(['worktree', 'prune'], { write: true }).pipe(Effect.ignore)
        return refused(`the seeds on ${session.facts.target} could not be read: ${messageOf(made.failure)}`)
      }
      if (!json)
        world.err(`${session.facts.target} at ${made.success.cut.slice(0, 12)}, as pushed (--here reads this checkout)`)
      return yield* read(made.success.path)
    }),
  )
}

export function seedListAt(
  options: { project: string | null; json?: boolean },
  world: SeedWorld = liveWorld,
  branch: SeedBranchParts,
  seedParts: Pick<SeedParts, 'recipe' | 'seedFiles'> = realSeedParts,
  recipeAt: (project: string | null, root: string) => ReturnType<SeedParts['recipe']> = recipeOf,
): Effect.Effect<number, unknown> {
  return inSeedWorktree('seed list', options, world, branch, (path) =>
    seedListing({ ...options, root: path }, world, { ...seedParts, recipe: (p) => recipeAt(p, path) }),
  )
}

export function seedShowAt(
  options: { project: string | null; name: string; json?: boolean },
  world: SeedWorld = liveWorld,
  branch: SeedBranchParts,
  seedParts: Pick<SeedParts, 'recipe' | 'seedFiles'> = realSeedParts,
  recipeAt: (project: string | null, root: string) => ReturnType<SeedParts['recipe']> = recipeOf,
): Effect.Effect<number, unknown> {
  return inSeedWorktree('seed show', options, world, branch, (path) =>
    seedShow({ ...options, root: path }, world, { ...seedParts, recipe: (p) => recipeAt(p, path) }),
  )
}
