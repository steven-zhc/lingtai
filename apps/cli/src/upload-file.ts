/**
 * The file an `upload` step names (ADR 0132 §2): a name inside `<verify.seeds>/files/`, read-only, and nothing else.
 * `files/` has no SEED.md, so `readSeeds` skips it as a helper folder.
 */
import { realpath } from 'node:fs/promises'
import { join, sep } from 'node:path'

import { FileMissing, PageError } from '@lingtai/verify'
import { Effect } from 'effect'

const errnoOf = (e: unknown): string | undefined => (e as NodeJS.ErrnoException | null)?.code

/** The port over one seeds directory. The real path is taken on both sides, so a symlink cannot reach another path. */
export const uploadFilePort =
  (seedsDir: string) =>
  (name: string): Effect.Effect<string, PageError | FileMissing> =>
    Effect.gen(function* () {
      const root = yield* Effect.tryPromise({ try: () => realpath(join(seedsDir, 'files')), catch: (e) => e }).pipe(
        Effect.mapError((e) =>
          errnoOf(e) === 'ENOENT'
            ? new FileMissing({ message: `${name}: the seeds have no files/ folder` })
            : new PageError({ message: `files/ could not be read: ${String(e)}` }),
        ),
      )
      const found = yield* Effect.tryPromise({ try: () => realpath(join(root, name)), catch: (e) => e }).pipe(
        Effect.mapError((e) =>
          errnoOf(e) === 'ENOENT'
            ? new FileMissing({ message: `${name}: no such file in files/` })
            : new PageError({ message: `files/${name} could not be read: ${String(e)}` }),
        ),
      )
      if (!found.startsWith(root + sep)) {
        return yield* Effect.fail(new FileMissing({ message: `${name}: is not a file in files/` }))
      }
      return found
    })
