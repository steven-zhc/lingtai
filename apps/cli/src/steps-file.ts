/**
 * Putting a merged `cases.steps.json` in place (ADR 0132 §2, #1820).
 *
 * **A save made while `verify run` writes the file back is preserved, unless an editor writes through a file descriptor
 * it opened before the rename.** A rename cannot be made conditional on the destination's content, so the destination
 * is taken aside by rename, what was taken is read, and only a file identical to what the merge was made over lets the
 * merged temporary be hard-linked into the vacated place (`link` fails where something has appeared there, and never
 * replaces it). Anything else is a save: it is put back and the merge is made again over it. The cost is an instant in
 * which the file is absent, and a `*.aside` file left beside it if the process is killed inside that instant.
 *
 * **The exception, accepted:** an editor that opened the file before the rename and writes through that descriptor
 * writes into the taken-aside inode, which is then dropped; the placed file is the merge's, and the run reports
 * success. Comparing content cannot freeze an inode, and an editor does not take our lock.
 */
import { link, readFile, rename, rm, writeFile } from 'node:fs/promises'

import { type StepEntry, readSteps, writeSteps } from '@lingtai/verify'
import { Effect } from 'effect'

const code = (e: unknown): string | undefined => (e as NodeJS.ErrnoException).code
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export interface PlaceDeps {
  readonly stepsPath: string
  /** Where the merged file is written first, and where the file taken aside waits; both beside `stepsPath`. */
  readonly tmp: string
  readonly aside: string
  /** The entries to lay over the file as it is now. */
  readonly merge: (current: StepEntry[]) => StepEntry[]
  /** Called after the temporary is written and before the destination is taken: a test's place to save. */
  readonly beforeTake?: () => Promise<void>
}

export const placeSteps = (deps: PlaceDeps): Effect.Effect<StepEntry[], unknown> =>
  Effect.gen(function* () {
    const { stepsPath, tmp, aside } = deps
    const attempt = <A>(f: () => Promise<A>) => Effect.tryPromise({ try: f, catch: (e) => e })
    const drop = attempt(() => rm(aside, { force: true }))
    const readNow = attempt(() => readFile(stepsPath, 'utf8')).pipe(
      Effect.catch((e) => (code(e) === 'ENOENT' ? Effect.succeed(null) : Effect.fail(e))),
    )
    const putBack = attempt(() => link(aside, stepsPath))
    for (let round = 0; round < 10; round++) {
      const nowText = yield* readNow
      const nowRead = readSteps(nowText)
      if (!nowRead.ok) return yield* Effect.fail(new Error(nowRead.reason))
      const merged = deps.merge(nowRead.entries)
      yield* attempt(() => writeFile(tmp, writeSteps(merged)))
      if (deps.beforeTake !== undefined) yield* attempt(deps.beforeTake)
      const taken = yield* attempt(() => rename(stepsPath, aside)).pipe(
        Effect.as(true),
        Effect.catch((e) => (code(e) === 'ENOENT' ? Effect.succeed(false) : Effect.fail(e))),
      )
      if (taken) {
        const tookText = yield* attempt(() => readFile(aside, 'utf8'))
        if (tookText !== nowText) {
          // A save landed after the merge's read: it goes back where it was and the merge is made over it.
          const back = yield* putBack.pipe(Effect.result)
          if (back._tag === 'Failure') {
            // Another save is already in its place; this one stays in the aside file, named and never deleted.
            return yield* Effect.fail(
              new Error(
                code(back.failure) === 'EEXIST'
                  ? `${stepsPath} was saved twice while it was being written; the earlier save is kept in ${aside}`
                  : `could not put ${stepsPath} back: ${messageOf(back.failure)}; it is kept in ${aside}`,
              ),
            )
          }
          yield* drop
          continue
        }
      } else if (nowText !== null) {
        // It was there at the read and is gone now: somebody moved or deleted it. Read it again.
        continue
      }
      const placed = yield* attempt(() => link(tmp, stepsPath)).pipe(
        Effect.as(true),
        Effect.catch((e) =>
          code(e) === 'EEXIST'
            ? Effect.succeed(false)
            : // Whatever stopped the placing, the file that was taken goes back before the run fails.
              (taken ? putBack.pipe(Effect.andThen(drop), Effect.ignore) : Effect.void).pipe(
                Effect.andThen(Effect.fail(e)),
              ),
        ),
      )
      // Not placed: a save arrived in the gap, and the file taken is the one the merge was read from. Merge again.
      if (taken) yield* drop
      if (placed) return merged
    }
    return yield* Effect.fail(new Error(`${stepsPath} kept changing while it was being written; run again`))
  })
