import { readFile } from 'node:fs/promises'

import { Effect } from 'effect'

/** How much of a seed's log a judge is given: its end, where the seed that did not take stopped (#1825). */
export const SEED_LOG_TAIL = 8_000

/**
 * **What a seed that did not take printed** (#1825, 0108 §25): the end of its `seeds.log`, with the parameters it was tried
 * with and what its commands answered. A failure's message names that file and nothing of what is in it, and a judge told
 * only a path has been given nothing to tell a tooling fault from the code's or a service that answered late. Fails with
 * the reason the file could not be read, which the judge is then told in its place.
 */
export const readSeedLog = (path: string): Effect.Effect<string, string> =>
  Effect.tryPromise({
    try: () => readFile(path, 'utf8'),
    catch: (error) => (error instanceof Error ? error.message : String(error)),
  }).pipe(Effect.map((text) => text.slice(-SEED_LOG_TAIL)))
