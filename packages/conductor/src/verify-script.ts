/**
 * The ticket's acceptance script as the `verify:` action reads it (#1648): a file in the worktree. A file that is not
 * there is `Absent` — which `brief` tickets pass without — and any other failure is `Unreadable`, an environment
 * failure and never *no script*.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { VerifyScriptRead } from '@lingtai/actions'
import { Effect } from 'effect'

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
