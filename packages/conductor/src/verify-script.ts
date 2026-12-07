/**
 * The ticket's acceptance script as the `verify:` action reads it (#1648): a file in the worktree. A file that is not
 * there is `Absent` — which `brief` tickets pass without — and any other failure is `Unreadable`, an environment
 * failure and never *no script*.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { SeedFilesError, type SeedFilesPort, type VerifyScriptRead } from '@lingtai/actions'
import { Effect } from 'effect'

/** The text of the recipe's `verify.example`, or null where it is not there or cannot be read (#1646). */
export const readExampleIn = (worktree: string, path: string): Effect.Effect<string | null> =>
  Effect.tryPromise({ try: () => readFile(join(worktree, path), 'utf8'), catch: () => null }).pipe(
    Effect.catch(() => Effect.succeed(null)),
  )

export const readScriptIn = (worktree: string, path: string): Effect.Effect<VerifyScriptRead> =>
  Effect.tryPromise({
    try: () => readFile(join(worktree, path), 'utf8'),
    catch: (e) => e as NodeJS.ErrnoException,
  }).pipe(
    Effect.map((text): VerifyScriptRead => ({ _tag: 'Text', text })),
    Effect.catch((e) =>
      Effect.succeed<VerifyScriptRead>(
        e.code === 'ENOENT' ? { _tag: 'Absent' } : { _tag: 'Unreadable', said: e.message },
      ),
    ),
  )

/**
 * The seeds directory as the acceptance action reads it (#1700): paths come back in the form `dir` was asked in
 * (repo-relative), and the IO joins the worktree. A directory or file that is not there is `null`; any other failure
 * is a `SeedFilesError`, never an empty list.
 */
export const seedFilesIn = (worktree: string): SeedFilesPort => {
  const failed = (e: unknown) => new SeedFilesError({ message: (e as Error).message })
  const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'
  return {
    list: (dir) =>
      Effect.tryPromise({
        try: () => readdir(join(worktree, dir), { withFileTypes: true }),
        catch: (e) => e,
      }).pipe(
        Effect.map((entries): readonly string[] | null =>
          entries.filter((d) => d.isDirectory()).map((d) => `${dir.replace(/\/+$/, '')}/${d.name}`),
        ),
        Effect.catch((e) => (missing(e) ? Effect.succeed(null) : Effect.fail(failed(e)))),
      ),
    read: (file) =>
      Effect.tryPromise({ try: () => readFile(join(worktree, file), 'utf8'), catch: (e) => e }).pipe(
        Effect.catch((e) => (missing(e) ? Effect.succeed(null) : Effect.fail(failed(e)))),
      ),
  }
}
