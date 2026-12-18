/**
 * **The restart a change to the verification path owes** (#1858).
 *
 * A ticket that changes the code acceptance runs on is not run by acceptance, and the daemon keeps the copy of that
 * code it loaded at start (Node caches a module at import), so the change does nothing until the daemon restarts.
 * Read from git, never from a landing event: the range is `daemon: currency`'s own (`<running>..<base>`), so a change a
 * person merged by hand is named too, and it stops by itself once the daemon's start commit contains the change.
 */
import { onVerificationPath } from '@lingtai/actions'
import { codeCurrencyEffect, type Currency, lastBeat, type CodeVersion } from '@lingtai/daemon'
import { readStatusEffect } from '@lingtai/daemon/control'
import { gitEffect } from '@lingtai/repo'
import { Effect } from 'effect'

import { versionFacts } from './version.ts'

/** The newest commit in a `log --name-only --format=@@%h` output (newest first) that touched the path, or null. */
export function newestOnVerificationPath(log: string): string | null {
  let sha: string | null = null
  const files: string[] = []
  const flush = (): string | null => (sha !== null && onVerificationPath(files).length > 0 ? sha : null)
  for (const line of log.split('\n')) {
    if (line.startsWith('@@')) {
      const hit = flush()
      if (hit !== null) return hit
      sha = line.slice(2)
      files.length = 0
    } else if (line !== '') files.push(line)
  }
  return flush()
}

/** The commit on the base, past the running one, that changed the verification path; null where none, or the read failed. */
export const verificationPathChange = (c: Currency, cwd?: string): Effect.Effect<string | null> =>
  c.unknown !== null || c.running === null || c.behind.length === 0
    ? Effect.succeed(null)
    : gitEffect(
        ['log', '--name-only', '--format=@@%h', `${c.running}..${c.base}`],
        cwd === undefined ? {} : { cwd },
      ).pipe(
        Effect.map(newestOnVerificationPath),
        Effect.orElseSucceed(() => null),
      )

/** The sentence `status` and `doctor` carry. */
export const restartHintSentence = (sha: string): string =>
  `the verification path changed in ${sha} — restart the daemon to use it`

/**
 * The hint as `status` reads it: only while a daemon is up, from a checkout, and with a commit recorded; any read
 * that fails is no line (`daemon: currency` already says it could not compare).
 */
export const restartHintOfBeacon = (
  build: Pick<ReturnType<typeof versionFacts>, 'form'> = versionFacts(),
): Effect.Effect<string | null> =>
  build.form === 'binary'
    ? Effect.succeed(null)
    : readStatusEffect().pipe(
        Effect.flatMap((st) =>
          st === null || !lastBeat(st).up || !st.codeSha
            ? Effect.succeed(null)
            : codeCurrencyEffect({ sha: st.codeSha, dirty: st.codeDirty } satisfies CodeVersion).pipe(
                Effect.flatMap((c) => verificationPathChange(c)),
              ),
        ),
        Effect.orElseSucceed(() => null),
      )
