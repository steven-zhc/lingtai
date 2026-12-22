// What every seed command shares: E2E_HOME is checked first, then LINGTAI_HOME is set on this process to it, and only
// then is the store loaded, because loading it opens the log under LINGTAI_HOME (unset, it falls back to the operator's
// own ~/.lingtai). The assignment has to come before the import.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'

import { Effect } from 'effect'

import { answerOf, exitCodeOf } from './answer.ts'
import { homeOf, recipeFor, toError, type SeedEnv } from './seeds.ts'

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

/**
 * Prints `line` as the last line of stdout and exits with its code. `writeSync` on fd 1, not `console.log`: stdout to a
 * pipe is asynchronous on macOS and `process.exit` would drop a buffered line, which Lingtai would read as no answer.
 */
const finish = (line: string): never => {
  writeSync(1, `${line}\n`)
  process.exit(exitCodeOf(line))
}

/** An `is_error` answer: what the command was refused or failed at, said where Lingtai reads it. */
export const refuse = (command: 'run' | 'taken-if', error: unknown): never =>
  finish(answerOf(command, { ok: false, error }))

let mine: { file: string; started: string } | undefined

const write = (home: string, intent: Intent) => {
  mkdirSync(intentDir(home), { recursive: true })
  writeFileSync(mine!.file, JSON.stringify(intent))
}

/**
 * The first thing a `make.ts` does, before it reads its flags: records that this invocation started and has not
 * finished, in a file of its own, so one refused at its flags still leaves `taken-if:` an unfinished attempt.
 */
export function begin(seed: string, argv: readonly string[] = []): void {
  const home = homeOf(process.env)
  if (typeof home !== 'string') return refuse('run', home.refused)
  const started = String(Date.now()).padStart(15, '0')
  const id = `${started}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  mine = { file: join(intentDir(home), `${seed}--${id}.json`), started }
  write(home, { seed, project: projectNamed(argv), merged: [], closed: [], started, done: false })
}

/**
 * Checks `E2E_HOME`, then hands `body` the home and the store it names, and prints the one JSON line `command` answers:
 * `made` (or `taken`) when `body` succeeds, `is_error` when it fails or the home is refused. A check's `NotThere` is
 * `taken: false`; a parent's data absent (`NeedsFirst`) is `is_error` and its message names the seed to run first.
 * With an `intent`, it is written before `body` runs and marked done only after `body` succeeds, so a run that
 * fails leaves an unfinished intent that `taken-if:` refuses.
 */
export async function main<T>(
  body: (home: string, store: import('@lingtai/event-store').EventStore) => Effect.Effect<T, Error>,
  intent?: Omit<Intent, 'done' | 'started'>,
  command: 'run' | 'taken-if' = 'run',
): Promise<never> {
  const home = homeOf(process.env)
  if (typeof home !== 'string') return refuse(command, home.refused)
  process.env.LINGTAI_HOME = home
  const { eventStore } = await import('@lingtai/event-store')
  const asked =
    intent === undefined || mine === undefined ? undefined : { ...intent, started: mine.started, done: false }
  if (asked !== undefined) write(home, asked)
  // A read that dies (a store that will not open) is an `is_error` answer, not a stack trace.
  const guarded = body(home, eventStore).pipe(
    Effect.catchDefect((d) => Effect.fail(d instanceof Error ? d : new Error(String(d)))),
  )
  const exit = await Effect.runPromise(Effect.result(guarded))
  if (exit._tag === 'Failure') return refuse(command, exit.failure)
  if (asked !== undefined) {
    write(home, { ...asked, done: true })
  }
  const lines = exit.success
  return finish(
    answerOf(command, {
      ok: true,
      message: Array.isArray(lines) && lines.every((l) => typeof l === 'string') ? lines.join('; ') : '',
    }),
  )
}

/**
 * Makes `{home}/<project>/repo`, a checkout with one commit on `main` and the personal branch `lingtai-base` beside
 * it, and writes `{home}/<project>/recipe.yml` naming it as `repo.remote`. Both are inside the project's directory,
 * which `e2e:reset` removes whole.
 */
export const recipeIn = (home: string) => (project: string) =>
  Effect.try({
    try: () => {
      const dir = join(home, project)
      const repo = join(dir, 'repo')
      mkdirSync(repo, { recursive: true })
      const who = { GIT_AUTHOR_NAME: 'seed', GIT_AUTHOR_EMAIL: 'seed@example.invalid' }
      const env = { ...process.env, ...who, GIT_COMMITTER_NAME: 'seed', GIT_COMMITTER_EMAIL: 'seed@example.invalid' }
      const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe', env })
      git('init', '--quiet', '--initial-branch=main')
      git('commit', '--quiet', '--allow-empty', '-m', 'the project as it was registered')
      git('branch', 'lingtai-base')
      writeFileSync(join(dir, 'recipe.yml'), recipeFor(repo))
    },
    catch: toError,
  })

/** The project's own ticket table, in the database the log is in (`processTicketSqlEffect`), as `ticketsFor` opens it. */
export const ticketTable = (): Pick<SeedEnv, 'nextTicket' | 'openTicket'> => {
  const tableOf = (project: string) =>
    Effect.gen(function* () {
      const { processTicketSqlEffect } = yield* Effect.promise(() => import('@lingtai/event-store'))
      const { makeDbTickets } = yield* Effect.promise(() => import('@lingtai/conductor/db-tickets'))
      return makeDbTickets(yield* processTicketSqlEffect(), project)
    })
  return {
    nextTicket: (project) =>
      tableOf(project).pipe(
        Effect.flatMap((t) => t.listIssuesSince(new Date(0))),
        Effect.map((all) => all.reduce((n, t) => Math.max(n, t.number), 0) + 1),
      ),
    openTicket: (project, ticket) =>
      tableOf(project).pipe(
        Effect.flatMap((t) => t.createIssue(ticket)),
        Effect.map((t) => t.number),
      ),
  }
}

/** Everything a `make.ts` hands its seed. */
export const seedEnv = (home: string, store: import('@lingtai/event-store').EventStore): SeedEnv => ({
  store,
  recipe: recipeIn(home),
  ...ticketTable(),
})

/** A flag parse refusal: an `is_error` answer carrying the usage line. */
export function usage(message: string, line: string, command: 'run' | 'taken-if' = 'run'): never {
  return refuse(command, `${message}\nusage: ${line}`)
}
