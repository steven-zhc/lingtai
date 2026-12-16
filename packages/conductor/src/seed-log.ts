import { readFile } from 'node:fs/promises'

import { Effect } from 'effect'

/** How much of a seed's own part of the log a judge is given: its end, where the seed that did not take stopped (#1825). */
export const SEED_LOG_TAIL = 8_000

const GIVEN = '=== given: '

/**
 * **The part of `seeds.log` that is one seed's** (#1825): the file is the whole run's, and each `given:` writes its own
 * `=== given: <seed> <sentence>` header and everything after it up to the next. The seed a step names is the one read:
 * the last part headed by that seed and that sentence, else the last headed by that seed, so a later seed's output —
 * a passing one's included — is never what a judge is given for an earlier one's failure. `null` where the file has none.
 */
export function seedPartOf(log: string, step: string): string | null {
  const named = /^given: (\S+) ?(.*)$/s.exec(step)
  if (named === null) return null
  const [, seed, sentence] = named
  const starts: number[] = []
  for (const m of log.matchAll(/^=== given: /gm)) starts.push(m.index)
  const parts = starts.map((at, i) => log.slice(at, starts[i + 1] ?? log.length))
  const header = (part: string): string => part.split('\n', 1)[0]!.slice(GIVEN.length)
  const own = parts.filter((p) => header(p) === seed || header(p).startsWith(`${seed} `))
  const exact = own.filter((p) => header(p) === `${seed} ${sentence}`.trimEnd())
  return (exact.at(-1) ?? own.at(-1)) ?? null
}

/**
 * **What a seed that did not take printed** (#1825, 0108 §25): the end of *its own part* of `seeds.log`, with the
 * parameters it was tried with and what its commands answered. A failure's message names that file and nothing of what is
 * in it, and a judge told only a path has been given nothing to tell a tooling fault from the code's or a service that
 * answered late. Fails with the reason the file could not be read, or that it holds no part for the seed, which the judge
 * is then told in its place.
 */
export const readSeedLog = (path: string, step: string): Effect.Effect<string, string> =>
  Effect.tryPromise({
    try: () => readFile(path, 'utf8'),
    catch: (error) => (error instanceof Error ? error.message : String(error)),
  }).pipe(
    Effect.flatMap((text) => {
      const part = seedPartOf(text, step)
      return part === null
        ? Effect.fail(`${path} holds no part for the step \`${step}\``)
        : Effect.succeed(part.slice(-SEED_LOG_TAIL))
    }),
  )
