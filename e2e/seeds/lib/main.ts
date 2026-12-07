// What every seed command shares: LINGTAI_HOME is checked first, and only then is the store loaded, because
// loading it opens the log under LINGTAI_HOME (unset, it falls back to the operator's own ~/.lingtai).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'

import { RECIPE, homeOf } from './seeds.ts'

/** Checks `LINGTAI_HOME`, then hands `body` the home and the store it names; exits 2 on a refusal, 1 on a failure. */
export async function main<T>(
  body: (home: string, store: import('@lingtai/event-store').EventStore) => Effect.Effect<T, Error>,
): Promise<never> {
  const home = homeOf(process.env)
  if (typeof home !== 'string') {
    console.error(home.refused)
    process.exit(2)
  }
  const { eventStore } = await import('@lingtai/event-store')
  const exit = await Effect.runPromise(Effect.result(body(home, eventStore)))
  if (exit._tag === 'Failure') {
    console.error(exit.failure.message)
    process.exit(1)
  }
  process.exit(0)
}

/** Writes `{home}/<project>/recipe.yml`. */
export const recipeIn = (home: string) => (project: string) =>
  Effect.try({
    try: () => {
      const dir = join(home, project)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'recipe.yml'), RECIPE)
    },
    catch: (e) => (e instanceof Error ? e : new Error(String(e))),
  })

/** A flag parse refusal: usage on stderr, exit 2. */
export function usage(message: string, line: string): never {
  console.error(`${message}\nusage: ${line}`)
  process.exit(2)
}
