// What every seed command shares: LINGTAI_HOME is checked first, and only then is the store loaded, because
// loading it opens the log under LINGTAI_HOME (unset, it falls back to the operator's own ~/.lingtai).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'

import { RECIPE, homeOf } from './seeds.ts'

/**
 * What one `make.ts` invocation was asked for, kept in a file of its own under `{home}/.seeds/` so `taken-if:` can
 * check it. Each invocation writes only its own file, so a later one finishing never covers an earlier one's failure.
 */
export interface Intent {
  readonly seed: string
  readonly project: string | null
  readonly merged: number[]
  readonly closed: number[]
  readonly started: string
  done: boolean
}

export const intentDir = (home: string) => join(home, '.seeds')

/** The project an invocation names, read loosely so even one refused at its flags is attributed to it. The last `--project` wins, as in `parseArgs`. */
export const projectNamed = (argv: readonly string[]): string | null => {
  let named: string | null = null
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k]!
    if (a === '--') break
    if (a === '--project') named = argv[k + 1] && !argv[k + 1]!.startsWith('--') ? argv[k + 1]! : null
    else if (a.startsWith('--project=') && a.length > 10) named = a.slice(10)
  }
  return named
}

let mine: { file: string; started: string } | undefined

const write = (home: string, intent: Intent) => {
  mkdirSync(intentDir(home), { recursive: true })
  writeFileSync(mine!.file, JSON.stringify(intent))
}

/** Every invocation of `seed`, oldest start first. */
export const attemptsOf = (home: string, seed: string): Intent[] => {
  const dir = intentDir(home)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.startsWith(`${seed}--`) && f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Intent)
    .filter((i) => i.seed === seed)
}

/**
 * The first thing a `make.ts` does, before it reads its flags: records that this invocation started and has not
 * finished, in a file of its own, so one refused at its flags still leaves `taken-if:` an unfinished attempt.
 */
export function begin(seed: string, argv: readonly string[] = []): void {
  const home = homeOf(process.env)
  if (typeof home !== 'string') {
    console.error(home.refused)
    process.exit(2)
  }
  const started = String(Date.now()).padStart(15, '0')
  const id = `${started}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  mine = { file: join(intentDir(home), `${seed}--${id}.json`), started }
  write(home, { seed, project: projectNamed(argv), merged: [], closed: [], started, done: false })
}

/**
 * Checks `LINGTAI_HOME`, then hands `body` the home and the store it names; exits 2 on a refusal, 1 on a failure.
 * With an `intent`, it is written before `body` runs and marked done only after `body` succeeds, so a run that
 * fails leaves an unfinished intent that `taken-if:` refuses.
 */
export async function main<T>(
  body: (home: string, store: import('@lingtai/event-store').EventStore) => Effect.Effect<T, Error>,
  intent?: Omit<Intent, 'done' | 'started'>,
): Promise<never> {
  const home = homeOf(process.env)
  if (typeof home !== 'string') {
    console.error(home.refused)
    process.exit(2)
  }
  const { eventStore } = await import('@lingtai/event-store')
  const asked =
    intent === undefined || mine === undefined ? undefined : { ...intent, started: mine.started, done: false }
  if (asked !== undefined) write(home, asked)
  const exit = await Effect.runPromise(Effect.result(body(home, eventStore)))
  if (exit._tag === 'Failure') {
    console.error(exit.failure.message)
    process.exit(1)
  }
  if (asked !== undefined) {
    write(home, { ...asked, done: true })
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
