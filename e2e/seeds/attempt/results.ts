import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parsePayload } from '@lingtai/domain'
import { Effect } from 'effect'

import {
  DEFAULT_RED_EVIDENCE,
  HEAD,
  attemptEvents,
  longWorktree,
  type Step,
} from '../lib/attempt.ts'
import { NeedsFirst, readClaim, toError, type SeedEnv } from '../lib/seeds.ts'

/** Where the `results` fixture's files go, under the run's directory: round 0 (the build's), execution 1. */
export const RESULTS_DIR = join('verify', '0-1')

type Events = ReturnType<typeof attemptEvents>

/**
 * `--results yes` (#1961): the attempt's events with a `verify` action on the build step's outcome. It is the log's own
 * proof that acceptance ran on this commit, which makes the board's Use cases chip appear and the results read as this
 * commit's. Red with the build when the build is red; a green build with red use cases is a real state too.
 */
export const withResults = (events: Events): Events =>
  events.map((e) => {
    const data = e.data as { outcome?: { step?: string; actions: Record<string, unknown>[] } }
    if (e.type !== 'StepEnded' || data.outcome?.step !== 'build') return e
    const first = data.outcome.actions[0] as { evidence: string; result: unknown }
    const verify = {
      plugin: 'verify',
      name: 'acceptance',
      onSha: HEAD,
      evidence: first.evidence,
      yields: 'verdict',
      result: first.result,
    }
    const next = { ...data, outcome: { ...data.outcome, actions: [...data.outcome.actions, verify] } }
    return { ...e, data: parsePayload('StepEnded', next) } as (typeof events)[number]
  })

/** The committed use-case results `--results yes` writes: Allure's own files, real PNGs among them. */
export const RESULTS_FIXTURE = fileURLToPath(new URL('./fixture/', import.meta.url))

/**
 * Writes the fixture as the run's `verify/0-1/allure-results/` under `home` (the board's `stateDir()`: `E2E_HOME` is
 * `LINGTAI_HOME` for every seed) and the `commit` file the board judges freshness by, which names `HEAD`. Not an event:
 * it is the disk half of what the build's `verify` action logged.
 */
export const writeResults = (home: string, project: string, runId: string): Effect.Effect<string[], Error> =>
  Effect.tryPromise({
    try: async () => {
      const dir = join(home, 'runs', project, runId, RESULTS_DIR)
      const results = join(dir, 'allure-results')
      await mkdir(results, { recursive: true })
      const names = await readdir(RESULTS_FIXTURE)
      await Promise.all(names.map((n) => copyFile(join(RESULTS_FIXTURE, n), join(results, n))))
      await writeFile(join(dir, 'commit'), `${HEAD}\n`)
      return names
    },
    catch: toError,
  })

/** The `attempt` seed with `--results yes`: the lib's `attempt`, with the verify action and the files (#1961). */
export const attemptWithResultsSeed = (
  args: {
    project: string
    ticket: string
    until?: Step
    red?: Step
    evidence?: string
    worktree?: string
    results?: 'yes'
    home: string
  },
  env: SeedEnv,
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const claim = yield* readClaim(args.project, args.ticket, env.store)
    if (claim === null) {
      return yield* Effect.fail(
        new NeedsFirst(`ticket ${args.project}#${args.ticket} has no TicketClaimed; run the ticket seed first`),
      )
    }
    const built = attemptEvents(claim.runId, {
      project: args.project,
      ticket: args.ticket,
      worktree: args.worktree ? args.worktree : longWorktree(args.home, args.project, args.ticket),
      evidence: args.evidence ? args.evidence : DEFAULT_RED_EVIDENCE,
      until: args.until ?? null,
      red: args.red ?? null,
    })
    const events = args.results === 'yes' ? withResults(built) : built
    // One append: a process that dies partway leaves the whole attempt or none of it.
    yield* Effect.tryPromise({ try: () => env.store.append(claim.runId, 0, events), catch: toError })
    if (args.results === 'yes') yield* writeResults(args.home, args.project, claim.runId)
  })
