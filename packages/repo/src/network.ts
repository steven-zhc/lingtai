import { UNREACHABLE_WAITS, classify } from '@lingtai/domain'
import { type Duration, Effect, Result } from 'effect'

import { InsideRetry, RepoFailed } from './git.ts'

/**
 * Run `effect` again while it fails because origin could not be reached, or
 * answered a push with a 5xx (`remote-error`, #1125).
 *
 * **The push rule's only user** (#1597): a fetch is retried by the git port itself, or by
 * `retryGit(mirrorWrite(…))` when it holds a permit — which takes and releases a permit per try and
 * sleeps with none held (0122 §6, #1026).
 *
 * When the tries run out the last `RepoFailed` comes back with `(after N tries)`
 * on its detail; a caller reads it with `classify`.
 */
export const retryUnreachable = <A, R>(
  effect: Effect.Effect<A, RepoFailed, R>,
  waits: readonly Duration.Input[] = UNREACHABLE_WAITS,
): Effect.Effect<A, RepoFailed, R> =>
  Effect.gen(function* () {
    const tries = waits.length + 1
    for (let i = 0; ; i++) {
      const result = yield* Effect.result(effect)
      if (Result.isSuccess(result)) return result.success
      const err = result.failure
      const said = classify({ platform: 'git', text: err.stderr ?? err.detail })?.kind
      if (said !== 'unreachable' && said !== 'remote-error') return yield* Effect.fail(err)
      const wait = waits[i]
      if (wait === undefined) {
        return yield* Effect.fail(new RepoFailed({ ...err, detail: `${err.detail} (after ${tries} tries)` }))
      }
      yield* Effect.sleep(wait)
    }
  })

/**
 * The push rule, in one place (#1688): `retryUnreachable` around `push`, with `settle` run
 * inside each try on a failure. A push is never retried blind (#1125) — a 5xx or a lost
 * reply may have been applied, so a failed try is *looked at* by `settle`, which either
 * returns a success (the push is done) or the failure this try ends with. `settle` runs
 * inside each try, so what it reads is retried with the command; `pushSettled` never
 * inspects or rewrites what it returns. `settle` is required so every push states its look;
 * `Effect.fail` means "no look".
 */
export const pushSettled = <R>(
  push: Effect.Effect<string, RepoFailed, R>,
  settle: (err: RepoFailed) => Effect.Effect<string, RepoFailed, R>,
  waits: readonly Duration.Input[] = UNREACHABLE_WAITS,
): Effect.Effect<string, RepoFailed, R> =>
  retryUnreachable(
    // Inside a push's try the git port runs each command once (D2): this loop is the one that retries.
    Effect.gen(function* () {
      const tried = yield* Effect.result(push)
      return Result.isSuccess(tried) ? tried.success : yield* settle(tried.failure)
    }).pipe(Effect.provideService(InsideRetry, true)),
    waits,
  )

/**
 * The look for a push leased to a sha (#1125): on `stale info`, ask origin with `ls-remote`
 * and accept the push if every expected ref is already at its sha. A failed read that is
 * `unreachable` returns its own failure (so the try is retried); any other returns the
 * push's error. `git` is the caller's runner, since this package cannot reach the conductor's.
 */
export const staleLeaseSettled =
  <R>(
    git: (args: string[]) => Effect.Effect<string, RepoFailed, R>,
    expect: ReadonlyArray<readonly [ref: string, sha: string]>,
  ) =>
  (err: RepoFailed): Effect.Effect<string, RepoFailed, R> =>
    !/stale info/i.test(err.stderr ?? err.detail)
      ? Effect.fail(err)
      : Effect.gen(function* () {
          const listed = yield* Effect.result(git(['ls-remote', 'origin', ...expect.map(([ref]) => ref)]))
          if (Result.isFailure(listed)) {
            return yield* Effect.fail(
              classify({ platform: 'git', text: listed.failure.stderr ?? listed.failure.detail })?.kind ===
                'unreachable'
                ? listed.failure
                : err,
            )
          }
          const held = new Map(
            listed.success
              .split('\n')
              .map((line) => line.split(/\s+/))
              .map(([sha, ref]) => [ref, sha] as const),
          )
          return expect.every(([ref, sha]) => held.get(ref) === sha) ? '' : yield* Effect.fail(err)
        })
