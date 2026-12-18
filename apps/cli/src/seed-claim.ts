/**
 * A seed command's claim on a worktree id (#1838): `@lingtai/env`'s file lock, so the kernel drops it when the process
 * dies and a killed command never blocks the next one. This module holds nothing else, so the integration test's child
 * can import it without the agent runtime. The key is `seed:<project>:<id>`, in the lock directory's own root; the
 * `locks/seed/<project>/*.lock` files `O_EXCL` and a pid used to write are not read by anything, and are safe to remove.
 * A lock file is never deleted, to release it or otherwise (`lock.ts`: two holders).
 */
import type { Locker } from '@lingtai/env/lock'
import { Effect } from 'effect'
import type { Scope } from 'effect'

/** Taken, or refused by a holder that is running: a kernel lock is held only while its process runs. */
export type ClaimAnswer = { ok: true } | { ok: false; holder: string | null }

export const claimKey = (project: string, id: string): string => `seed:${project}:${id}`

/** How a refusal says who holds the claim, for the line a command ends with. */
export const holderLine = (holder: string | null): string =>
  holder === null ? 'held by a process that did not name itself' : `running: ${holder}`

export const seedClaim =
  (locker: Locker, project: string, dir: string) =>
  (id: string): Effect.Effect<ClaimAnswer, Error, Scope.Scope> =>
    Effect.gen(function* () {
      const key = claimKey(project, id)
      const result = yield* Effect.tryPromise({
        try: () => locker.tryLock(key, 'lingtai'),
        catch: (cause) => new Error(`could not take the seed claim ${key} in ${dir}: ${String(cause)}`, { cause }),
      })
      if (!result.ok) return { ok: false, holder: result.holder } as const
      yield* Effect.addFinalizer(() => Effect.ignore(Effect.tryPromise(() => result.lock.release())))
      return { ok: true } as const
    })
