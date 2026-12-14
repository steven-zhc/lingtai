/**
 * The ticket's acceptance cases as the `verify:` action reads it (#1648): a file in the worktree. A file that is not
 * there is `Absent` — which `brief` tickets pass without — and any other failure is `Unreadable`, an environment
 * failure and never *no cases*.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { SeedFilesError, type SeedFilesPort, type VerifyCasesRead } from '@lingtai/actions'
import { repoRoot } from '@lingtai/env'
import { EXAMPLE_TEMPLATE } from '@lingtai/recipe'
import { Effect } from 'effect'

/** The text of the recipe's `verify.example`, or null where it is not there or cannot be read (#1646). */
export const readExampleIn = (worktree: string, path: string): Effect.Effect<string | null> =>
  Effect.tryPromise({ try: () => readFile(join(worktree, path), 'utf8'), catch: () => null }).pipe(
    Effect.catch(() => Effect.succeed(null)),
  )

/**
 * Lingtai's generic example (#1770), from its own checkout. Unlike `readExampleIn` a failure is an error naming the
 * path: a broken install is never answered with a quiet fall back to the one-sentence prompt.
 */
export const readTemplate = (): Effect.Effect<string, Error> => {
  const path = join(repoRoot(), EXAMPLE_TEMPLATE)
  return Effect.tryPromise({
    try: () => readFile(path, 'utf8'),
    catch: (e) => new Error(`the example template at ${path} could not be read: ${(e as Error).message}`),
  })
}

export const readCasesIn = (worktree: string, path: string): Effect.Effect<VerifyCasesRead> =>
  Effect.tryPromise({
    try: () => readFile(join(worktree, path), 'utf8'),
    catch: (e) => e as NodeJS.ErrnoException,
  }).pipe(
    Effect.map((text): VerifyCasesRead => ({ _tag: 'Text', text })),
    Effect.catch((e) =>
      Effect.succeed<VerifyCasesRead>(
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
