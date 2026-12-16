import { readFile } from 'node:fs/promises'

import { Effect } from 'effect'

/** How much of a seed's own part of the log a judge is given: its end, where the seed that did not take stopped (#1825). */
export const SEED_LOG_TAIL = 8_000

/** The line a not-taken message and a part of the log both carry; `@lingtai/verify`'s `INVOCATION` says it first (#1825). */
export const INVOCATION = 'seed invocation: '

/** Which `given:` of the log a not-taken message names, or null where it names none. */
export const invocationIn = (message: string): string | null => {
  const m = new RegExp(`^${INVOCATION}([0-9a-f-]+)$`, 'm').exec(message)
  return m === null ? null : m[1]!
}

/**
 * **The part of `seeds.log` that is one `given:`'s** (#1825): the file is the whole run's, and each `given:` writes its
 * own `=== given: <seed> <sentence>` header, the line `seed invocation: <port id>-<n>` and everything after it up to the next.
 * The part read is the one the failure names by that identity and no other: `n` is a port's own count and a port recreated over the same log restarts it, so it is never enough alone: the same seed and sentence are asked again by every use
 * case that repeats them, so neither is an identity, and a later call's output — a passing one's included — is never
 * what a judge is given for an earlier one's failure. `null` where no part carries that number.
 */
export function seedPartOf(log: string, invocation: string): string | null {
  const starts: number[] = []
  for (const m of log.matchAll(/^=== given: /gm)) starts.push(m.index)
  const parts = starts.map((at, i) => log.slice(at, starts[i + 1] ?? log.length))
  return parts.find((p) => p.split('\n', 2)[1] === `${INVOCATION}${invocation}`) ?? null
}

/**
 * **What a seed that did not take printed** (#1825, 0108 §25): the end of *its own part* of `seeds.log`, with the
 * parameters it was tried with and what its commands answered. A failure's message names that file and nothing of what is
 * in it, and a judge told only a path has been given nothing to tell a tooling fault from the code's or a service that
 * answered late. Fails with the reason the file could not be read, or that it holds no part for the seed, which the judge
 * is then told in its place.
 */
export const readSeedLog = (path: string, invocation: string): Effect.Effect<string, string> =>
  Effect.tryPromise({
    try: () => readFile(path, 'utf8'),
    catch: (error) => (error instanceof Error ? error.message : String(error)),
  }).pipe(
    Effect.flatMap((text) => {
      const part = seedPartOf(text, invocation)
      return part === null
        ? Effect.fail(`${path} holds no part for given ${invocation}`)
        : Effect.succeed(part.slice(-SEED_LOG_TAIL))
    }),
  )
